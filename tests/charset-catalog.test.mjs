import assert from "node:assert/strict";
import test from "node:test";
import { isDollarCharset, padCharsetSheet } from "../src/charset-catalog.js";

function withMockDocument(fn) {
	const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
	const canvases = [];
	globalThis.document = {
		createElement(tag) {
			assert.equal(tag, "canvas");
			const calls = [];
			const canvas = {
				width: 0,
				height: 0,
				calls,
				getContext(kind) {
					assert.equal(kind, "2d");
					return {
						clearRect(x, y, w, h) {
							calls.push(["clearRect", x, y, w, h]);
						},
						drawImage(src, x, y) {
							calls.push(["drawImage", src, x, y]);
						}
					};
				}
			};
			canvases.push(canvas);
			return canvas;
		}
	};
	try {
		return fn(canvases);
	} finally {
		if (originalDocument) {
			Object.defineProperty(globalThis, "document", originalDocument);
		} else {
			delete globalThis.document;
		}
	}
}

test("isDollarCharset detects dollar-prefixed sheet names and URLs", () => {
	assert.equal(isDollarCharset("$hero.png"), true);
	assert.equal(isDollarCharset("/games/yume/CharSet/$hero.png"), true);
	assert.equal(isDollarCharset("/games/yume/CharSet/%24hero.png?v=1"), true);
	assert.equal(isDollarCharset("hero.png"), false);
	assert.equal(isDollarCharset("/games/yume/CharSet/hero$1.png"), false);
	assert.equal(isDollarCharset(""), false);
});

test("padCharsetSheet pads sheets smaller than 288x256 with transparent space", () => {
	withMockDocument((canvases) => {
		const small = { width: 72, height: 128 };
		const padded = padCharsetSheet(small, "/games/yume/CharSet/npc.png");

		assert.notEqual(padded, small);
		assert.equal(canvases.length, 1);
		assert.equal(padded.width, 288);
		assert.equal(padded.height, 256);
		assert.deepEqual(padded.calls, [
			["clearRect", 0, 0, 288, 256],
			["drawImage", small, 0, 0]
		]);

		const halfHeight = { width: 288, height: 128 };
		const paddedHalf = padCharsetSheet(halfHeight, "row.png");
		assert.equal(paddedHalf.width, 288);
		assert.equal(paddedHalf.height, 256);
	});
});

test("padCharsetSheet leaves 288x256+ sheets and $-prefixed sheets unchanged", () => {
	withMockDocument((canvases) => {
		const standard = { width: 288, height: 256 };
		assert.equal(padCharsetSheet(standard, "hero.png"), standard);

		const large = { width: 576, height: 512 };
		assert.equal(padCharsetSheet(large, "hd.png"), large);

		const dollar = { width: 72, height: 128 };
		assert.equal(padCharsetSheet(dollar, "$boss.png"), dollar);
		assert.equal(padCharsetSheet(dollar, "/games/yume/CharSet/%24boss.png"), dollar);

		assert.equal(canvases.length, 0);
	});
});
