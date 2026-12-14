#!/usr/bin/env node
// Narration Booth: a local page that plays a film muted, shows its script in time with the picture and records the
// narrator's microphone. The take streams to disk while it is recorded, so a closed tab or a crash keeps what was said.
//   node server.mjs <session.json> [--port 4317]
import http from "node:http";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, openSync, writeSync, closeSync, readSync, fstatSync, appendFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { loadSession } from "./lib/session.mjs";
import { wavHeader } from "./lib/wav.mjs";

const args = process.argv.slice(2);
const sessionFile = args.find((a) => !a.startsWith("--"));
const portArg = args.indexOf("--port");
const PORT = +(portArg >= 0 ? args[portArg + 1] : process.env.PORT || 4317);
if (!sessionFile) {
	console.error("usage: node server.mjs <session.json> [--port 4317]");
	process.exit(1);
}
const PUBLIC = path.join(import.meta.dirname, "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".wav": "audio/wav", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".svg": "image/svg+xml" };

// takes in progress: id → { raw (path of the float samples so far), rate, events }
const open = new Map();
// local time: take-20261214-201530
const stamp = (d = new Date()) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${[d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join("")}`;

const send = (res, code, body, type = "application/json") => {
	res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
	res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve, reject) => {
	const parts = [];
	req.on("data", (c) => parts.push(c));
	req.on("end", () => resolve(Buffer.concat(parts)));
	req.on("error", reject);
});
// files with byte ranges, so the browser can seek in the film
const sendFile = (req, res, file) => {
	if (!existsSync(file)) return send(res, 404, { error: "not found" });
	const size = statSync(file).size, type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
	const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
	if (!range) {
		res.writeHead(200, { "content-type": type, "content-length": size, "accept-ranges": "bytes", "cache-control": "no-store" });
		return createReadStream(file).pipe(res);
	}
	const start = range[1] ? +range[1] : size - +range[2], end = range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1;
	if (start >= size || start > end) { res.writeHead(416, { "content-range": `bytes */${size}` }); return res.end(); }
	res.writeHead(206, { "content-type": type, "content-length": end - start + 1, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes", "cache-control": "no-store" });
	createReadStream(file, { start, end }).pipe(res);
};
// a raw file of 32-bit float samples becomes a WAV next to it
const finishTake = (take) => {
	const fd = openSync(take.raw, "r"), bytes = fstatSync(fd).size, out = openSync(take.wav, "w");
	writeSync(out, wavHeader(bytes, take.rate));
	const buf = Buffer.alloc(1 << 20);
	for (let pos = 0; pos < bytes;) { const n = readSync(fd, buf, 0, buf.length, pos); writeSync(out, buf, 0, n); pos += n; }
	closeSync(fd); closeSync(out);
	unlinkSync(take.raw);
	return bytes / 4 / take.rate;
};

const server = http.createServer(async (req, res) => {
	try {
		const url = new URL(req.url, "http://localhost"), session = loadSession(sessionFile);
		if (req.method === "GET" && url.pathname === "/api/session") return send(res, 200, session.public);
		if (req.method === "GET" && url.pathname === "/media/video") return sendFile(req, res, session.video);
		if (req.method === "GET" && url.pathname.startsWith("/takes/")) return sendFile(req, res, path.join(session.out, path.basename(decodeURIComponent(url.pathname))));
		// POST /api/takes { rate } → { id }
		if (req.method === "POST" && url.pathname === "/api/takes") {
			const { rate } = JSON.parse((await readBody(req)).toString() || "{}");
			if (!(rate >= 8000 && rate <= 192000)) return send(res, 400, { error: "rate" });
			mkdirSync(session.out, { recursive: true });
			const id = `take-${stamp()}`, base = path.join(session.out, id);
			open.set(id, { raw: `${base}.f32`, wav: `${base}.wav`, json: `${base}.json`, rate, events: [], started: new Date().toISOString() });
			writeFileSync(`${base}.f32`, "");
			console.log(`recording ${id} at ${rate} Hz`);
			return send(res, 200, { id });
		}
		const m = /^\/api\/takes\/(take-[\d-]+)\/(append|mark|finish)$/.exec(url.pathname);
		if (req.method === "POST" && m) {
			const take = open.get(m[1]);
			if (!take) return send(res, 404, { error: "no such take in progress" });
			const body = await readBody(req);
			// samples arrive in order: the page sends the next batch only after this one is written
			if (m[2] === "append") { appendFileSync(take.raw, body); return send(res, 200, { ok: true }); }
			if (m[2] === "mark") { take.events.push(...[].concat(JSON.parse(body.toString()))); return send(res, 200, { ok: true }); }
			const seconds = finishTake(take);
			writeFileSync(take.json, JSON.stringify({ session: session.public.title, started: take.started, sampleRate: take.rate, seconds: +seconds.toFixed(3), events: take.events }, null, "\t"));
			open.delete(m[1]);
			console.log(`saved ${take.wav} (${seconds.toFixed(1)} s)`);
			return send(res, 200, { file: take.wav, url: `/takes/${path.basename(take.wav)}`, seconds, next: session.public.next ? session.public.next.replaceAll("{file}", take.wav) : "" });
		}
		if (req.method === "GET") {
			const file = path.join(PUBLIC, path.normalize(url.pathname === "/" ? "/index.html" : url.pathname));
			if (file.startsWith(PUBLIC) && existsSync(file) && statSync(file).isFile()) return send(res, 200, readFileSync(file), TYPES[path.extname(file)] || "application/octet-stream");
		}
		send(res, 404, { error: "not found" });
	} catch (e) {
		console.error(e);
		send(res, 500, { error: e.message });
	}
});

// a take left open when the server stops is still written out
const closeOpenTakes = () => { for (const take of open.values()) { const s = finishTake(take); writeFileSync(take.json, JSON.stringify({ started: take.started, sampleRate: take.rate, seconds: s, events: take.events, unfinished: true }, null, "\t")); console.log(`saved unfinished ${take.wav}`); } process.exit(0); };
process.on("SIGINT", closeOpenTakes);
process.on("SIGTERM", closeOpenTakes);

const session = loadSession(sessionFile);
server.listen(PORT, "127.0.0.1", () => {
	console.log(`Narration Booth: ${session.public.title} (${session.public.cards.length} cards)`);
	console.log(`  film   ${session.video}`);
	console.log(`  takes  ${session.out}`);
	console.log(`  open   http://localhost:${PORT}`);
});
