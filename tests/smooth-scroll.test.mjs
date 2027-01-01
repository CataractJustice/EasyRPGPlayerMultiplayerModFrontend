import test from "node:test";
import assert from "node:assert/strict";

import { createSmoothScroller } from "../src/smooth-scroll.js";

test("bottom anchoring is immediate for near-bottom messages and viewport resizes", () => {
	const oldResizeObserver = globalThis.ResizeObserver;
	let resizeCallback;

	globalThis.ResizeObserver = class {
		constructor(callback) {
			resizeCallback = callback;
		}

		observe() {}
	};

	try {
		const element = {
			scrollTop: 820,
			scrollHeight: 1000,
			clientHeight: 100,
			addEventListener() {},
		};
		const scroller = createSmoothScroller(element);

		assert.equal(scroller.isAtBottom(), true);
		element.scrollTop = 819;
		assert.equal(scroller.isAtBottom(), false);
		element.scrollTop = 820;

		scroller.scrollToBottom();
		assert.equal(element.scrollTop, 900);

		element.clientHeight = 200;
		resizeCallback();
		assert.equal(element.scrollTop, 800);

		element.clientHeight = 80;
		resizeCallback();
		assert.equal(element.scrollTop, 920);
	} finally {
		globalThis.ResizeObserver = oldResizeObserver;
	}
});
