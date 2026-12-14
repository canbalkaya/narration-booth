// Reads a session file: the film, where takes go, and the script as cards with the time each line starts in the film.
// Paths in the file are relative to it. It is read again on every request, so edits show up on reload.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

export const loadSession = (file) => {
	const abs = path.resolve(file), dir = path.dirname(abs), s = JSON.parse(readFileSync(abs, "utf8"));
	if (!s.video) throw new Error(`${file}: "video" is required`);
	if (!Array.isArray(s.cards) || !s.cards.length) throw new Error(`${file}: "cards" needs at least one card`);
	const video = path.resolve(dir, s.video);
	if (!existsSync(video)) throw new Error(`${file}: the film ${video} doesn't exist`);
	const cards = s.cards.map((c, i) => {
		if (typeof c.text !== "string" || !(c.at >= 0)) throw new Error(`${file}: card ${i + 1} needs "text" and "at" (seconds into the film)`);
		return { id: c.id || `card-${i + 1}`, text: c.text, note: c.note || "", at: +c.at, end: c.end >= c.at ? +c.end : null };
	}).sort((a, b) => a.at - b.at);
	return {
		video,
		out: path.resolve(dir, s.out || "takes"),
		public: { title: s.title || path.basename(dir), tips: s.tips || [], next: s.next || "", lead: s.lead ?? 1, cards },
	};
};
