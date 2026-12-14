// A WAV header for mono 32-bit float samples (WAVE_FORMAT_IEEE_FLOAT): lossless, with no clipping to worry about.
export const wavHeader = (dataBytes, rate) => {
	const h = Buffer.alloc(58);
	h.write("RIFF", 0); h.writeUInt32LE(50 + dataBytes, 4); h.write("WAVE", 8);
	h.write("fmt ", 12); h.writeUInt32LE(18, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(1, 22);
	h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(32, 34); h.writeUInt16LE(0, 36);
	h.write("fact", 38); h.writeUInt32LE(4, 42); h.writeUInt32LE(dataBytes / 4, 46);
	h.write("data", 50); h.writeUInt32LE(dataBytes, 54);
	return h;
};
