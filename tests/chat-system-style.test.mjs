import { test } from "node:test";
import assert from "node:assert/strict";
import { systemPalette, contrast, frameStrip } from "../src/chat-system-style.js";

// A 160x80 system graphic, transparent, with rectangles painted on it
function sheet(rects = []) {
	const width = 160, height = 80, data = new Uint8ClampedArray(width * height * 4);
	const paint = (x0, y0, w, h, [r, g, b, a = 255]) => {
		for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.set([r, g, b, a], (y * width + x) * 4);
	};
	for (const [x, y, w, h, color] of rects) paint(x, y, w, h, color);
	return { width, height, data };
}

const FONTS = [
	[0, 48, 16, 16, [240, 240, 240]],   // colour 0: text
	[16, 48, 16, 16, [120, 200, 255]],  // colour 1: names
	[32, 48, 16, 16, [255, 220, 100]],  // colour 2: highlight
	[48, 48, 16, 16, [150, 150, 150]],  // colour 3: disabled
];

test("a dark plain window keeps the game's colours", () => {
	const p = systemPalette(sheet([[0, 0, 32, 32, [20, 20, 60]], [32, 0, 32, 32, [200, 50, 50]], ...FONTS]));
	assert.deepEqual(p.background, [20, 20, 60]);
	assert.deepEqual(p.frame, [200, 50, 50]);
	assert.deepEqual(p.text, [240, 240, 240]);
	assert.deepEqual(p.name, [120, 200, 255]);
	assert.deepEqual(p.shadow, [0, 0, 0]);
});

test("a bright busy window gets dark text, readable on its darkest pixels", () => {
	// Checkerboard of white and light grey, pale game text
	const rects = [];
	for (let y = 0; y < 32; y += 4) for (let x = 0; x < 32; x += 4) rects.push([x, y, 4, 4, (x + y) % 8 ? [255, 255, 255] : [170, 170, 170]]);
	const p = systemPalette(sheet([...rects, ...FONTS]));
	const darkest = [170, 170, 170];
	assert.ok(contrast(p.text, darkest) >= 7, "text");
	for (const key of ["name", "highlight", "muted"]) {
		assert.ok(contrast(p[key], darkest) >= 6, key);
	}
	assert.deepEqual(p.shadow, [255, 255, 255]);
});

test("every colour reaches the contrast rules on the lightest part of the window", () => {
	// Dim reds on a dark red pattern with a bright quarter
	const p = systemPalette(sheet([
		[0, 0, 32, 32, [60, 20, 20]], [0, 0, 16, 16, [120, 50, 50]],
		[0, 48, 16, 16, [210, 150, 150]], [16, 48, 16, 16, [150, 60, 60]], [48, 48, 16, 16, [130, 80, 80]],
	]));
	const lightest = [120, 50, 50];
	assert.ok(contrast(p.text, lightest) >= 7);
	assert.ok(contrast(p.name, lightest) >= 6);
	assert.ok(contrast(p.muted, lightest) >= 6);
});

test("not a system graphic", () => {
	assert.equal(systemPalette({ width: 32, height: 32, data: new Uint8ClampedArray(32 * 32 * 4) }), null);
	assert.equal(systemPalette(null), null);
});

test("the scrollbar thumb is the stroke of the frame's left edge, without corners", () => {
	const size = 32, data = new Uint8ClampedArray(size * size * 4);
	for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
		const corner = (x < 8 || x >= 24) && (y < 8 || y >= 24);
		// Columns 2..4 are the stroke (red, corners green), the rest transparent
		if (x >= 2 && x < 5) data.set(corner ? [0, 255, 0, 255] : [255, 0, 0, 255], (y * size + x) * 4);
	}
	const strip = frameStrip({ width: size, height: size, data }, { outer: 2, thickness: 3 });
	assert.equal(strip.width, 3);
	assert.equal(strip.height, 16);
	for (let i = 0; i < strip.data.length; i += 4) assert.deepEqual([...strip.data.subarray(i, i + 4)], [255, 0, 0, 255]);
	assert.equal(frameStrip({ width: size, height: size, data }, { outer: 0, thickness: 0 }), null);
});
