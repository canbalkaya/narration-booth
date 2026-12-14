// Hands the microphone's samples to the page in blocks of 4096 (about 85 ms at 48 kHz), with each block's peak for the meter.
class Recorder extends AudioWorkletProcessor {
	constructor() {
		super();
		this.buf = new Float32Array(4096);
		this.n = 0;
		this.peak = 0;
	}
	process(inputs) {
		const ch = inputs[0] && inputs[0][0];
		if (!ch) return true;
		for (let i = 0; i < ch.length; i++) {
			const v = ch[i], a = v < 0 ? -v : v;
			this.buf[this.n++] = v;
			if (a > this.peak) this.peak = a;
			if (this.n === this.buf.length) {
				this.port.postMessage({ samples: this.buf, peak: this.peak }, [this.buf.buffer]);
				this.buf = new Float32Array(4096);
				this.n = 0;
				this.peak = 0;
			}
		}
		return true;
	}
}
registerProcessor("recorder", Recorder);
