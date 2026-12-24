import test from "node:test";
import assert from "node:assert/strict";
import { makeIndexedPngIndex0Transparent } from "../src/png-loader.js";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function makeChunk(type, data = []) {
	const out = new Uint8Array(12 + data.length);
	const len = data.length;
	out[0] = (len >>> 24) & 0xff;
	out[1] = (len >>> 16) & 0xff;
	out[2] = (len >>> 8) & 0xff;
	out[3] = len & 0xff;
	for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8);
	// Dummy CRC for test inputs
	return out;
}

function makeIHDR(colorType) {
	const data = new Uint8Array(13);
	data[3] = 1; // width = 1
	data[7] = 1; // height = 1
	data[8] = 8; // bit depth = 8
	data[9] = colorType;
	return makeChunk("IHDR", data);
}

function concatBytes(...arrays) {
	const total = arrays.reduce((sum, a) => sum + a.length, 0);
	const out = new Uint8Array(total);
	let offset = 0;
	for (const a of arrays) {
		out.set(a, offset);
		offset += a.length;
	}
	return out;
}

function parseChunks(bytes) {
	const chunks = [];
	let offset = 8;
	while (offset + 12 <= bytes.length) {
		const length = (
			(bytes[offset] << 24) |
			(bytes[offset + 1] << 16) |
			(bytes[offset + 2] << 8) |
			bytes[offset + 3]
		) >>> 0;
		const type = String.fromCharCode(
			bytes[offset + 4],
			bytes[offset + 5],
			bytes[offset + 6],
			bytes[offset + 7]
		);
		const data = bytes.subarray(offset + 8, offset + 8 + length);
		const crc = (
			(bytes[offset + 8 + length] << 24) |
			(bytes[offset + 9 + length] << 16) |
			(bytes[offset + 10 + length] << 8) |
			bytes[offset + 11 + length]
		) >>> 0;
		chunks.push({ type, data, crc });
		offset += 12 + length;
	}
	return chunks;
}

test("inserts tRNS with index 0 transparent for indexed PNG without tRNS", () => {
	const png = concatBytes(
		new Uint8Array(PNG_SIGNATURE),
		makeIHDR(3),
		makeChunk("PLTE", [255, 0, 255, 0, 0, 0]),
		makeChunk("IDAT", [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]),
		makeChunk("IEND")
	);

	const patched = makeIndexedPngIndex0Transparent(png);
	const chunks = parseChunks(patched);

	assert.deepEqual(
		chunks.map((c) => c.type),
		["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]
	);
	assert.deepEqual(Array.from(chunks[2].data), [0]);
});

test("sets tRNS[0] to 0 when indexed PNG already has tRNS with opaque index 0", () => {
	const png = concatBytes(
		new Uint8Array(PNG_SIGNATURE),
		makeIHDR(3),
		makeChunk("PLTE", [255, 0, 255, 0, 0, 0]),
		makeChunk("tRNS", [255, 128]),
		makeChunk("IDAT", [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]),
		makeChunk("IEND")
	);

	const patched = makeIndexedPngIndex0Transparent(png);
	const chunks = parseChunks(patched);
	const trns = chunks.find((c) => c.type === "tRNS");

	assert.deepEqual(Array.from(trns.data), [0, 128]);
});

test("returns indexed PNG unchanged when tRNS[0] is already 0", () => {
	const png = concatBytes(
		new Uint8Array(PNG_SIGNATURE),
		makeIHDR(3),
		makeChunk("PLTE", [255, 0, 255, 0, 0, 0]),
		makeChunk("tRNS", [0, 200]),
		makeChunk("IDAT", [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]),
		makeChunk("IEND")
	);

	const patched = makeIndexedPngIndex0Transparent(png);
	assert.equal(patched, png);
});

test("returns non-indexed PNG unchanged", () => {
	const png = concatBytes(
		new Uint8Array(PNG_SIGNATURE),
		makeIHDR(6),
		makeChunk("IDAT", [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]),
		makeChunk("IEND")
	);

	const patched = makeIndexedPngIndex0Transparent(png);
	assert.equal(patched, png);
});

test("returns non-PNG bytes unchanged", () => {
	const raw = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
	assert.equal(makeIndexedPngIndex0Transparent(raw), raw);
});
