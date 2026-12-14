// Narration Booth. The film plays muted and the script follows it; the microphone is recorded the whole time and
// streamed to the server in half-second batches. ← restarts the line on screen (or the one before it), so a retake
// is just reading it again: the take keeps everything, and the editing step keeps the last read of each line.
const $ = (id) => document.getElementById(id);
const S = await (await fetch("/api/session")).json();
const cards = S.cards, LEAD = S.lead;
document.title = `${S.title} · Narration Booth`;
$("title").textContent = S.title;
const film = $("film");
film.src = "/media/video";

// ---- state: idle → (rehearse) → countdown → recording → saving → done
let state = "idle";
const LABEL = { idle: "Ready", rehearse: "Rehearsing, not recording", countdown: "Recording", recording: "Recording", saving: "Saving", done: "Saved" };
const setState = (s) => {
	state = s;
	document.body.dataset.state = s;
	$("state").textContent = LABEL[s];
	$("rec-label").textContent = s === "countdown" || s === "recording" ? "Stop" : s === "saving" ? "Saving…" : "Record";
	$("rec").disabled = !mic.ready || s === "saving";
	$("done").hidden = s !== "done";
	$("prompt").hidden = s === "done";
	$("clock").hidden = !(s === "countdown" || s === "recording" || s === "saving");
};

// ---- the script
const tips = $("tips");
const tipList = document.createElement("ul");
for (const t of S.tips.length ? S.tips : ["Quiet room, the mic a hand-span from your mouth.", "After a mistake, press ← and read the line again."]) tipList.append(Object.assign(document.createElement("li"), { textContent: t }));
tips.replaceChildren(
	Object.assign(document.createElement("h1"), { textContent: "Before you press record" }),
	tipList,
	Object.assign(document.createElement("p"), { className: "start", textContent: "Space rehearses with the film. R records." }),
);
// "· · ·" in a line is a beat: drawn dim
const lineNodes = (text) => text.split("· · ·").flatMap((part, i) => (i ? [Object.assign(document.createElement("i"), { textContent: "· · ·" }), part] : [part]));
let current = -2;
const cardAt = (t) => { let i = -1; cards.forEach((c, k) => { if (c.at - LEAD <= t) i = k; }); return i; };
// before the first line's cue the first line waits on screen, dim
const show = (i) => {
	if (i === current) return;
	current = i;
	const idle = state === "idle";
	tips.hidden = !idle;
	$("card").hidden = idle;
	if (idle) return;
	const k = Math.max(i, 0), c = cards[k], n = cards[k + 1];
	$("note").textContent = c.note;
	$("line").replaceChildren(...lineNodes(c.text));
	$("next").replaceChildren(...(n ? lineNodes(n.text) : ["Stay quiet until the film ends."]));
};
const tick = () => {
	const t = film.currentTime, i = cardAt(t);
	show(i);
	const k = Math.max(i, 0), c = cards[k];
	if (state !== "idle") {
		const end = c.end ?? cards[k + 1]?.at ?? film.duration;
		$("pace").style.width = `${Math.max(0, Math.min(1, (t - c.at) / (end - c.at))) * 100}%`;
		$("line").classList.toggle("soon", t < c.at);
	}
	$("progress").style.width = `${film.duration ? (t / film.duration) * 100 : 0}%`;
	if (take) $("clock").textContent = clock(take.frames / mic.rate);
	requestAnimationFrame(tick);
};
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// ---- the film
const seek = (t) => { film.currentTime = Math.max(0, Math.min(t, film.duration || t)); if (state === "rehearse" || state === "recording") film.play(); };
const back = () => {
	// within a line's first second and a half (or before it starts), ← goes to the line before; later, it restarts this one
	const i = current >= 0 && film.currentTime - cards[current].at > 1.5 ? current : Math.max(0, current - 1);
	seek(cards[i].at - LEAD);
	mark("retake", i);
};
const next = () => { const i = Math.min(cards.length - 1, current + 1); seek(cards[i].at - LEAD); mark("skip", i); };
const playPause = () => {
	if (state === "idle" || state === "done") { setState("rehearse"); film.currentTime = 0; current = -2; }
	if (state !== "rehearse" && state !== "recording") return;
	if (film.paused) { film.play(); mark("play"); } else { film.pause(); mark("pause"); }
};
film.addEventListener("ended", () => {
	if (state === "rehearse") { setState("idle"); current = -2; film.currentTime = 0; }
	// the end of the film is the end of the read: two quiet seconds more, then the take is saved
	if (state === "recording") setTimeout(() => state === "recording" && film.ended && stop(), 2000);
});
$("sound").addEventListener("change", () => { film.muted = !$("sound").checked; });

// ---- the microphone
const mic = { ready: false, rate: 48000 };
let ctx, node, src, stream;
const openMic = async (deviceId) => {
	stream?.getTracks().forEach((t) => t.stop());
	// the browser's voice processing is for calls; for a voiceover it only colours the sound
	stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } } });
	if (!ctx) {
		try { ctx = new AudioContext({ sampleRate: 48000 }); } catch { ctx = new AudioContext(); }
		await ctx.audioWorklet.addModule("/recorder-worklet.js");
		node = new AudioWorkletNode(ctx, "recorder", { numberOfOutputs: 1, outputChannelCount: [1] });
		const sink = ctx.createGain();
		sink.gain.value = 0;
		node.connect(sink).connect(ctx.destination);
		node.port.onmessage = onAudio;
	}
	src?.disconnect();
	try { src = ctx.createMediaStreamSource(stream); } catch {
		// some browsers can't take a microphone into a context at another rate: use the hardware's
		await ctx.close(); ctx = null; return openMic(deviceId);
	}
	src.connect(node);
	await ctx.resume();
	mic.rate = ctx.sampleRate;
	mic.ready = true;
	const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
	const using = stream.getAudioTracks()[0]?.getSettings().deviceId;
	$("mic").replaceChildren(...devices.map((d, k) => Object.assign(document.createElement("option"), { value: d.deviceId, textContent: d.label || `Microphone ${k + 1}`, selected: d.deviceId === using })));
	$("mic").hidden = false;
	$("meter").hidden = false;
	$("enable").hidden = true;
	setState(state);
};
$("enable").addEventListener("click", () => openMic().catch(micError));
$("mic").addEventListener("change", () => { if (take) return; openMic($("mic").value).catch(micError); });
const micError = (e) => { hint(`The microphone didn't open: ${e.message}. Allow it for this page and try again.`, "bad"); };
navigator.mediaDevices?.addEventListener?.("devicechange", () => { if (mic.ready && !take) openMic($("mic").value).catch(() => openMic().catch(micError)); });

// meter: peak level over the last ~0.3 s, with a warning when the voice is too quiet or clips
let peaks = [], loud = [];
const onAudio = ({ data }) => {
	const db = data.peak > 0 ? 20 * Math.log10(data.peak) : -120;
	peaks.push(db); if (peaks.length > 4) peaks.shift();
	const p = Math.max(...peaks);
	$("level").style.width = `${Math.max(0, Math.min(1, (p + 60) / 60)) * 100}%`;
	$("level").className = p >= -1 ? "clip" : p >= -6 ? "hot" : "";
	$("peak").textContent = p <= -100 ? "–∞" : `${Math.round(p)} dB`;
	if (take && take.collecting) {
		take.queue.push(data.samples);
		take.frames += data.samples.length;
		loud.push(db); if (loud.length > 140) loud.shift(); // about 12 s
		if (state === "recording") {
			const top = Math.max(...loud);
			if (top >= -1) hint("Too loud: it clipped. Lower the input or sit a little further back.", "bad");
			else if (loud.length === 140 && top < -32) hint("Very quiet. Move closer to the mic or raise its input level.", "warn");
			else hint("");
		}
	}
};
const hint = (text, kind = "") => { $("hint").hidden = !text; $("hint").textContent = text; $("hint").className = `hint ${kind}`; };

// ---- the take: streamed to the server while it is recorded
let take = null;
const post = (url, body, type = "application/octet-stream") => fetch(url, { method: "POST", headers: { "content-type": type }, body }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${url}`))));
const mark = (action, card = current) => { if (take) post(`/api/takes/${take.id}/mark`, JSON.stringify({ t: +(take.frames / mic.rate).toFixed(3), action, card: cards[card]?.id ?? null, film: +film.currentTime.toFixed(3) }), "application/json").catch(() => {}); };
const upload = async () => {
	if (!take || take.busy || !take.queue.length) return;
	take.busy = true;
	const batch = take.queue.splice(0), n = batch.reduce((a, b) => a + b.length, 0), buf = new Float32Array(n);
	let o = 0; for (const b of batch) { buf.set(b, o); o += b.length; }
	try { await post(`/api/takes/${take.id}/append`, buf.buffer); take.failed = 0; } catch { take.queue.unshift(buf); take.failed = (take.failed || 0) + 1; if (take.failed > 3) hint("Can't reach the booth's server. Keep going: the take is held here until it's back.", "bad"); }
	take.busy = false;
};
setInterval(upload, 500);
const start = async () => {
	if (!mic.ready) return;
	await ctx.resume();
	const { id } = await post("/api/takes", JSON.stringify({ rate: mic.rate }), "application/json");
	take = { id, frames: 0, queue: [], collecting: true };
	loud = [];
	film.pause();
	film.currentTime = 0;
	current = -2;
	setState("countdown");
	$("count").hidden = false;
	// three seconds of the room first: the editing step measures the room's noise from it
	for (const n of [3, 2, 1]) { $("count-n").textContent = n; await new Promise((r) => setTimeout(r, 1000)); if (state !== "countdown") return; }
	$("count").hidden = true;
	setState("recording");
	film.play();
	mark("start", -1);
	addEventListener("beforeunload", guard);
};
const guard = (e) => { e.preventDefault(); e.returnValue = ""; };
const stop = async () => {
	if (!take) return;
	film.pause();
	$("count").hidden = true;
	setState("saving");
	hint("");
	take.collecting = false;
	while (take.queue.length || take.busy) { await upload(); await new Promise((r) => setTimeout(r, 100)); }
	const res = await post(`/api/takes/${take.id}/finish`, "");
	removeEventListener("beforeunload", guard);
	take = null;
	$("done-title").textContent = `Saved a ${clock(res.seconds)} take`;
	$("done-file").textContent = res.file;
	$("take").src = res.url;
	$("done-next").textContent = res.next;
	$("done-next-row").hidden = !res.next;
	setState("done");
};
$("rec").addEventListener("click", () => (take ? stop() : start()));
$("again").addEventListener("click", () => { setState("idle"); current = -2; film.currentTime = 0; });
$("copy").addEventListener("click", () => navigator.clipboard.writeText($("done-next").textContent).then(() => { $("copy").textContent = "Copied"; setTimeout(() => { $("copy").textContent = "Copy"; }, 1500); }));

// a clicked button gives focus back, so Space never presses it again
addEventListener("click", (e) => e.target.closest?.("button")?.blur());
// audio can only start after a click or a key
const wake = () => ctx?.resume();
addEventListener("pointerdown", wake);
addEventListener("keydown", (e) => {
	wake();
	if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("select, input, audio")) return;
	if (e.key === "r" || e.key === "R") { e.preventDefault(); take ? stop() : start(); }
	else if (e.key === " ") { e.preventDefault(); playPause(); }
	else if (e.key === "ArrowLeft" && (state === "rehearse" || state === "recording")) { e.preventDefault(); back(); }
	else if (e.key === "ArrowRight" && (state === "rehearse" || state === "recording")) { e.preventDefault(); next(); }
});

setState("idle");
if (!navigator.mediaDevices?.getUserMedia) hint("This browser can't record here. Open this page in Safari or Chrome at http://localhost.", "bad");
else if ((await navigator.permissions?.query({ name: "microphone" }).catch(() => null))?.state === "granted") openMic().catch(micError);
requestAnimationFrame(tick);
