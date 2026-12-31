import test from "node:test";
import assert from "node:assert/strict";
import { readPalettedBMP } from "../src/bmp-palette.js";

/** A 3x2 8 bit BMP, bottom-up rows, with a 3 colour palette. */
function bmp(rows) {
	const width = rows[0].length, height = rows.length, stride = (width + 3) & ~3;
	const palette = [[10, 20, 30], [200, 0, 0], [0, 0, 255]];
	const offset = 14 + 40 + 256 * 4;
	const bytes = new Uint8Array(offset + stride * height);
	const view = new DataView(bytes.buffer);
	bytes[0] = 0x42; bytes[1] = 0x4d;
	view.setUint32(10, offset, true);
	view.setUint32(14, 40, true);
	view.setInt32(18, width, true);
	view.setInt32(22, height, true);
	view.setUint16(26, 1, true);
	view.setUint16(28, 8, true);
	palette.forEach(([r, g, b], i) => bytes.set([b, g, r, 0], 54 + i * 4));
	rows.forEach((row, y) => bytes.set(row, offset + (height - 1 - y) * stride));
	return bytes;
}

test("palette index 0 is see-through, the others opaque, rows top to bottom", () => {
	const image = readPalettedBMP(bmp([[0, 1, 2], [2, 1, 0]]));
	assert.equal(image.width, 3);
	assert.equal(image.height, 2);
	assert.deepEqual([...image.data.slice(0, 12)], [10, 20, 30, 0, 200, 0, 0, 255, 0, 0, 255, 255]);
	assert.deepEqual([...image.data.slice(12, 16)], [0, 0, 255, 255]);
});

test("not a BMP: null", () => {
	assert.equal(readPalettedBMP(new Uint8Array(100)), null);
});
