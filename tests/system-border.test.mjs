// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cropTile, measureBorder, removeFakeTransparency, BORDER_TILE } from "../src/system-border.js";
import { readPalettedPNG } from "../src/png-palette.js";
import { decodeXYZ, systemFile, encodePalettedPNG, makeFake, cloneTile, alphaMask } from "./helpers.mjs";

const RED = [200, 40, 40];
const GREY = [90, 90, 90];
const MAGENTA = [255, 0, 255];
const LIME = [0, 255, 0];
const BLACK = [0, 0, 0];

/**
 * A synthetic 32x32 frame: a stroke `thick` pixels thick that starts `outer`
 * pixels from the tile edge (one value per side: top, right, bottom, left),
 * real transparency everywhere else, the outermost stroke corners cut off.
 */
function syntheticFrame({ outer = [1, 1, 1, 1], thick = [3, 3, 3, 3], stroke = RED }) {
	const size = 32;
	const data = new Uint8ClampedArray(size * size * 4);
	const [oT, oR, oB, oL] = outer;
	const [tT, tR, tB, tL] = thick;
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const dTop = y - oT, dBottom = size - 1 - y - oB, dLeft = x - oL, dRight = size - 1 - x - oR;
			const inRing = (dTop >= 0 && dTop < tT) || (dBottom >= 0 && dBottom < tB)
				|| (dLeft >= 0 && dLeft < tL) || (dRight >= 0 && dRight < tR);
			const inBounds = dTop >= 0 && dBottom >= 0 && dLeft >= 0 && dRight >= 0;
			if (!inRing || !inBounds) continue;
			const corner = (dTop === 0 || dBottom === 0) && (dLeft === 0 || dRight === 0);
			if (corner) continue;
			data.set([...stroke, 255], (y * size + x) * 4);
		}
	}
	return { width: size, height: size, data };
}

const sides = (m) => Object.fromEntries(Object.entries(m.sides).map(([k, v]) => [k, [v.outer, v.thickness, v.inner]]));
// Alpha of the 8 pixel frame ring only: the middle of the tile is never drawn
const ringAlpha = (tile) => alphaMask(tile).filter((_, p) => Math.min(p % 32, Math.floor(p / 32), 31 - (p % 32), 31 - Math.floor(p / 32)) < 8);
const inRing = (i) => { const p = i / 4; const x = p % 32, y = Math.floor(p / 32); return Math.min(x, y, 31 - x, 31 - y) < 8; };

// ---------------------------------------------------------------- measuring

test("measureBorder: transparent pixels outside and inside the stroke are counted", () => {
	const m = measureBorder(syntheticFrame({ outer: [1, 1, 1, 1], thick: [3, 3, 3, 3] }));
	assert.equal(m.empty, false);
	assert.deepEqual(sides(m), { top: [1, 3, 4], right: [1, 3, 4], bottom: [1, 3, 4], left: [1, 3, 4] });
});

test("measureBorder: the amount differs per side and is not always 4 pixels", () => {
	const m = measureBorder(syntheticFrame({ outer: [0, 2, 1, 3], thick: [2, 4, 5, 1] }));
	assert.deepEqual(sides(m), { top: [0, 2, 6], right: [2, 4, 2], bottom: [1, 5, 2], left: [3, 1, 4] });
	for (const [outer, thickness, inner] of Object.values(sides(m))) {
		assert.equal(outer + thickness + inner, BORDER_TILE.alloc);
	}
});

test("measureBorder: a frame using the whole allocation", () => {
	const m = measureBorder(syntheticFrame({ outer: [0, 0, 0, 0], thick: [8, 8, 8, 8] }));
	assert.deepEqual(sides(m).top, [0, 8, 0]);
});

test("measureBorder: a tile without any opaque pixel is empty", () => {
	const m = measureBorder({ width: 32, height: 32, data: new Uint8ClampedArray(32 * 32 * 4) });
	assert.equal(m.empty, true);
});

// ----------------------------------------------------------- fake transparency

test("fake transparency: a magenta key becomes real transparency, the stroke stays", () => {
	const real = syntheticFrame({ outer: [1, 1, 1, 1], thick: [3, 3, 3, 3] });
	const fake = makeFake(real, MAGENTA);
	const result = removeFakeTransparency(fake);
	assert.equal(result.changed, true);
	assert.deepEqual(result.keyColor, MAGENTA);
	assert.deepEqual(ringAlpha(fake), ringAlpha(real));
});

test("fake transparency: other key colours (lime, black) and uneven margins", () => {
	for (const key of [LIME, BLACK]) {
		const real = syntheticFrame({ outer: [2, 1, 2, 3], thick: [2, 3, 2, 2] });
		const fake = makeFake(real, key);
		assert.equal(removeFakeTransparency(fake).changed, true, `key ${key}`);
		assert.deepEqual(ringAlpha(fake), ringAlpha(real), `key ${key}`);
	}
});

test("fake transparency: key coloured pixels enclosed by the stroke are legitimate and stay", () => {
	// A black key, and a row of black pixels inside the red stroke
	const real = syntheticFrame({ outer: [1, 1, 1, 1], thick: [4, 4, 4, 4] });
	for (let x = 9; x < 23; x++) real.data.set([...BLACK, 255], (3 * 32 + x) * 4);
	const fake = makeFake(real, BLACK);
	const result = removeFakeTransparency(fake);
	assert.equal(result.changed, true);
	for (let x = 9; x < 23; x++) {
		const i = (3 * 32 + x) * 4;
		assert.deepEqual([...fake.data.subarray(i, i + 4)], [...BLACK, 255], `pixel ${x},3`);
	}
	assert.equal(fake.data[3], 0, "the outside of the tile is transparent now");
	assert.deepEqual(ringAlpha(fake), ringAlpha(real));
});

test("fake transparency: real transparency present means hands off", () => {
	const real = syntheticFrame({});
	const copy = cloneTile(real);
	const result = removeFakeTransparency(copy);
	assert.equal(result.changed, false);
	assert.equal(result.reason, "real-transparency");
	assert.deepEqual(Array.from(copy.data), Array.from(real.data));
});

test("fake transparency: a solid frame is not mistaken for a key", () => {
	const solid = syntheticFrame({ outer: [0, 0, 0, 0], thick: [8, 8, 8, 8] });
	for (let i = 0; i < solid.data.length; i += 4) solid.data[i + 3] = 255;
	const copy = cloneTile(solid);
	assert.equal(removeFakeTransparency(copy).changed, false);
	assert.deepEqual(Array.from(copy.data), Array.from(solid.data));
});

test("fake transparency: an opaque frame with a different colour on the window side is kept", () => {
	// Black outer corners (could pass for a key) but a grey band next to the window: grey is real
	const fake = makeFake(syntheticFrame({ outer: [0, 0, 0, 0], thick: [8, 8, 8, 8], stroke: GREY }), BLACK);
	for (let i = 0; i < fake.data.length; i += 4) {
		const p = i / 4;
		const x = p % 32, y = Math.floor(p / 32);
		if (Math.min(x, y, 31 - x, 31 - y) === 7) fake.data.set([...GREY, 255], i);
	}
	const copy = cloneTile(fake);
	assert.equal(removeFakeTransparency(copy).changed, false);
	assert.deepEqual(Array.from(copy.data), Array.from(fake.data));
});

test("fake transparency: a frame flush with the tile edge is found by its centre background", () => {
	// Like a 24 bit copy of a paletted graphic: stroke from the very edge, the rest (including
	// the middle behind the cursor arrows) in the old transparent palette colour
	const OLIVE = [128, 128, 0];
	const real = syntheticFrame({ outer: [0, 0, 0, 0], thick: [4, 4, 4, 4] });
	for (let i = 0; i < real.data.length; i += 4) {
		const p = i / 4, x = p % 32, y = Math.floor(p / 32);
		if (Math.min(x, y, 31 - x, 31 - y) >= 8 && x > 10 && x < 21 && y > 10 && y < 21) real.data.set([...GREY, 255], i); // an arrow
	}
	const fake = makeFake(real, OLIVE);
	const result = removeFakeTransparency(fake);
	assert.equal(result.changed, true);
	assert.deepEqual(result.keyColor, OLIVE);
	assert.deepEqual(ringAlpha(fake), ringAlpha(real));
	assert.deepEqual(sides(measureBorder(fake)).top, [0, 4, 4]);
});

test("fake transparency: an olive band that is NOT the background of the middle stays", () => {
	// Same flush frame, but the window side band is a legitimate opaque olive and the
	// middle is something else: nothing says olive is a key, so nothing is removed
	const OLIVE = [128, 128, 0];
	const frame = syntheticFrame({ outer: [0, 0, 0, 0], thick: [4, 4, 4, 4] });
	for (let i = 0; i < frame.data.length; i += 4) {
		const p = i / 4, x = p % 32, y = Math.floor(p / 32);
		const depth = Math.min(x, y, 31 - x, 31 - y);
		if (depth >= 4 && depth < 8) frame.data.set([...OLIVE, 255], i);
		else if (depth >= 8) frame.data.set([40, 40, 90, 255], i);
		else if (frame.data[i + 3] === 0) frame.data.set([...RED, 255], i); // no transparent corners
	}
	const copy = cloneTile(frame);
	assert.equal(removeFakeTransparency(copy).changed, false);
	assert.deepEqual(Array.from(copy.data), Array.from(frame.data));
});

test("fake transparency: a uniform tile is left alone", () => {
	const tile = { width: 32, height: 32, data: new Uint8ClampedArray(32 * 32 * 4).fill(255) };
	assert.equal(removeFakeTransparency(tile).changed, false);
});

// ------------------------------------------------- real system graphics (game)

const REAL = {
	a: "マイシステムa.xyz", b: "マイシステムb.xyz", c: "マイシステムc.xyz",
	money: "所持金表示用.xyz", empty: "透明.xyz",
};
const haveGraphics = fs.existsSync(systemFile(REAL.a));

test("real graphics: measured stroke and transparent margins", { skip: !haveGraphics }, () => {
	const border = (name) => measureBorder(cropTile(decodeXYZ(systemFile(REAL[name])), 32, 0));
	assert.deepEqual(sides(border("a")), { top: [1, 3, 4], right: [1, 3, 4], bottom: [1, 3, 4], left: [1, 3, 4] });
	assert.deepEqual(sides(border("b")), { top: [0, 3, 5], right: [0, 3, 5], bottom: [0, 3, 5], left: [0, 3, 5] });
	assert.deepEqual(sides(border("c")).top, [1, 4, 3]);
	assert.equal(border("empty").empty, true);
});

test("real graphics: with real transparency nothing is changed", { skip: !haveGraphics }, () => {
	for (const name of Object.values(REAL)) {
		const tile = cropTile(decodeXYZ(systemFile(name)), 32, 0);
		const before = Array.from(tile.data);
		const result = removeFakeTransparency(tile);
		assert.equal(result.changed, false, name);
		assert.deepEqual(Array.from(tile.data), before, name);
	}
});

test("real graphics: fake transparency is repaired to the exact original", { skip: !haveGraphics }, () => {
	for (const name of ["a", "b", "c"]) {
		const real = cropTile(decodeXYZ(systemFile(REAL[name])), 32, 0);
		for (const key of [MAGENTA, LIME]) {
			const fake = makeFake(real, key);
			const result = removeFakeTransparency(fake);
			assert.equal(result.changed, true, `${name} with key ${key}`);
			// Only the 8 pixel ring is the frame: the middle of the tile is never drawn
			for (let i = 0; i < real.data.length; i += 4) {
				if (!inRing(i)) continue;
				assert.equal(fake.data[i + 3], real.data[i + 3], `${name}/${key} alpha at pixel ${i / 4}`);
				if (real.data[i + 3]) {
					assert.deepEqual([...fake.data.subarray(i, i + 3)], [...real.data.subarray(i, i + 3)]);
				}
			}
		}
	}
});

test("real graphics: a frame that is solid up to the window, only the corners keyed (money display)", { skip: !haveGraphics }, () => {
	const real = cropTile(decodeXYZ(systemFile(REAL.money)), 32, 0);
	// Common key colours in the rounded corners are found and repaired exactly
	for (const key of [MAGENTA, LIME, [0, 255, 255]]) {
		const fake = makeFake(real, key);
		const result = removeFakeTransparency(fake);
		assert.equal(result.changed, true, `key ${key}`);
		assert.equal(result.reason, "corner-key");
		assert.deepEqual(result.keyColor, key);
		assert.deepEqual(ringAlpha(fake), ringAlpha(real), `key ${key}`);
	}
	// A few corner pixels in an arbitrary colour can't be told from artwork: nothing is removed
	for (const key of [[128, 128, 0], [255, 255, 255], [128, 128, 128]]) {
		const fake = makeFake(real, key);
		const before = Array.from(fake.data);
		assert.equal(removeFakeTransparency(fake).changed, false, `key ${key}`);
		assert.deepEqual(Array.from(fake.data), before, `key ${key}`);
	}
});

test("fake transparency: a solid dark frame with a dark middle is not mistaken for a key", () => {
	// Rounded magenta corners, but the frame itself is black, with a black tile middle:
	// black is the weak "middle background" candidate. Only the magenta corners may go.
	const real = syntheticFrame({ outer: [0, 0, 0, 0], thick: [8, 8, 8, 8], stroke: BLACK });
	const fake = makeFake(real, MAGENTA);
	for (let i = 0; i < fake.data.length; i += 4) fake.data[i + 3] = 255; // the middle: opaque black
	for (let i = 0; i < fake.data.length; i += 4) {
		const p = i / 4, x = p % 32, y = Math.floor(p / 32);
		if (Math.min(x, y, 31 - x, 31 - y) >= 8) fake.data.set([...BLACK, 255], i);
	}
	const result = removeFakeTransparency(fake);
	assert.notDeepEqual(result.keyColor, BLACK);
	// every black pixel of the frame is still there
	let blackLeft = 0;
	for (let p = 0; p < 1024; p++) {
		const x = p % 32, y = Math.floor(p / 32);
		if (Math.min(x, y, 31 - x, 31 - y) < 8 && fake.data[p * 4 + 3] === 255 && fake.data[p * 4] === 0 && fake.data[p * 4 + 1] === 0) blackLeft++;
	}
	assert.ok(blackLeft >= 700, `black frame pixels left: ${blackLeft}`);
});

// ----------------------------------------------------------- paletted PNG

test("paletted PNG: index 0 becomes transparent, other indices stay opaque (every filter)", async () => {
	const source = {
		width: 5, height: 3,
		indices: Uint8Array.from([0, 1, 2, 3, 0, 1, 0, 2, 0, 3, 2, 2, 1, 0, 0]),
		palette: Uint8Array.from([255, 0, 255, 10, 20, 30, 40, 50, 60, 70, 80, 90]),
	};
	for (const filter of [0, 1, 2, 3, 4]) {
		const png = await readPalettedPNG(encodePalettedPNG({ ...source, filter }));
		assert.ok(png, `filter ${filter}`);
		assert.equal(png.width, 5);
		for (let i = 0; i < 15; i++) {
			const k = source.indices[i];
			assert.deepEqual(
				[...png.data.subarray(i * 4, i * 4 + 4)],
				[source.palette[k * 3], source.palette[k * 3 + 1], source.palette[k * 3 + 2], k === 0 ? 0 : 255],
				`filter ${filter} pixel ${i}`,
			);
		}
	}
});

test("paletted PNG: 2 bit and 4 bit palettes", async () => {
	for (const bitDepth of [2, 4]) {
		const indices = Uint8Array.from({ length: 7 * 2 }, (_, i) => i % (1 << bitDepth));
		const palette = Uint8Array.from({ length: 16 * 3 }, (_, i) => (i * 7) % 256);
		const png = await readPalettedPNG(encodePalettedPNG({ width: 7, height: 2, indices, palette, bitDepth, filter: 4 }));
		for (let i = 0; i < 14; i++) {
			assert.equal(png.data[i * 4 + 3], indices[i] === 0 ? 0 : 255, `${bitDepth} bit pixel ${i}`);
			assert.equal(png.data[i * 4], palette[indices[i] * 3], `${bitDepth} bit pixel ${i} red`);
		}
	}
});

test("paletted PNG: a real system graphic round trips (XYZ -> PNG -> same pixels)", { skip: !haveGraphics }, async () => {
	const xyz = decodeXYZ(systemFile(REAL.a));
	const png = await readPalettedPNG(encodePalettedPNG({
		width: xyz.width, height: xyz.height, indices: xyz.indices, palette: xyz.palette, filter: 4,
	}));
	assert.deepEqual(Array.from(png.data), Array.from(xyz.data));
});

test("paletted PNG: anything else falls back to the browser decoder (null)", async () => {
	const base = { width: 2, height: 2, indices: Uint8Array.from([0, 1, 1, 0]), palette: Uint8Array.from([0, 0, 0, 1, 1, 1]) };
	assert.equal(await readPalettedPNG(encodePalettedPNG({ ...base, interlace: 1 })), null);
	assert.equal(await readPalettedPNG(encodePalettedPNG({ ...base, colorType: 2 })), null);
	assert.equal(await readPalettedPNG(new Uint8Array([1, 2, 3])), null);
});
