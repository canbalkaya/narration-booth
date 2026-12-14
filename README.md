# Narration Booth

Record a film's voiceover in the browser. The film plays muted, the script follows the picture line by line, and the microphone is saved as a lossless WAV while you read.

![Narration Booth recording the demo: the film above, the line to read below with its beats and direction note, the level meter and the recording clock in the header](docs/booth.png)

- **The film as a guide.** Each line appears a moment before its cue in the film and lights up when the picture reaches it. A thin bar shows how long the reference read took, so you can see the pace without being held to it.
- **Retakes without stopping.** Press ← to restart the line on screen (or go back to the one before it) and read it again. The take keeps everything; your editing step keeps the last read.
- **Nothing to lose.** The take streams to disk every half second while you record. If the tab closes or the server stops, the audio so far is still written out.
- **Clean sound.** The browser's echo cancellation, noise suppression and automatic gain are turned off, so the recording is just the microphone. It's saved as mono 32-bit float WAV at the device's rate (usually 48 kHz). The level meter warns when the voice clips or is very quiet.

No dependencies: Node 20 or later and a browser (Safari, Chrome, or the Codz Browser).

## Run it

```sh
node server.mjs examples/demo/session.json      # try it: a 31-second demo film and five lines
node server.mjs path/to/session.json            # your own film, at http://localhost:4317
node server.mjs path/to/session.json --port 5000
```

Open the address, press **Turn on the microphone**, pick the microphone and check the meter. Then:

| Key | |
| --- | --- |
| <kbd>Space</kbd> | Rehearse with the film (nothing is recorded), or pause / play it while recording |
| <kbd>R</kbd> | Record (three seconds of room tone, then the film starts) / stop |
| <kbd>←</kbd> | Retake: restart this line, or the previous one in a line's first second and a half |
| <kbd>→</kbd> | Skip to the next line |

When the film ends, the booth waits two quiet seconds and saves the take. The saved screen plays it back and shows the file and the session's next command.

## Session file

```json
{
	"title": "Launch film",
	"video": "../renders/launch-film.mp4",
	"out": "takes",
	"lead": 1.2,
	"next": "node build/narrate.mjs {file}",
	"tips": ["The quietest room you have.", "After a mistake, press ← and read the line again."],
	"cards": [
		{ "id": "vo-01", "text": "Meet the new app.", "note": "Warm, unhurried.", "at": 0.55, "end": 2.4 },
		{ "id": "vo-02", "text": "Build cited, · · · structured answers.", "at": 3.1 }
	]
}
```

- `video` and `out` are relative to the session file. Takes are saved in `out` (default `takes/`).
- `at` is the second in the film where the line starts; `end`, if given, is where the reference read of it ends (the pace bar). `lead` is how many seconds before `at` a line appears and where ← jumps back to (default 1).
- `· · ·` in a line is drawn as a dim beat.
- `next` is shown after saving, with `{file}` replaced by the take's path.
- The session is read again on every request, so edits show up when you reload the page.

The demo film is rendered from `examples/demo/film/index.html` with [HyperFrames](https://hyperframes.heygen.com).

## What a take is

Each take is `take-YYYYMMDD-HHMMSS.wav` with a `.json` beside it: the sample rate, the length, and every action with its time in the recording and in the film (start, retake, skip, pause, play). The markers are a record of the session; an editing step can use them, but doesn't have to.

## License

MIT
