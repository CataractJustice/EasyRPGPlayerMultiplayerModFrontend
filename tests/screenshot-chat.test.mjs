import test from "node:test";
import assert from "node:assert/strict";

import { parseCaptureMessage, formatOutgoingMessage } from "../src/capture-message.js";

test("parseCaptureMessage parses capture-only and capture+text messages", () => {
	assert.deepEqual(parseCaptureMessage("[Ab12Cd34Ef56Gh]"), {
		captureId: "Ab12Cd34Ef56Gh",
		text: "",
	});

	assert.deepEqual(parseCaptureMessage("[Ab12Cd34Ef56Gh] look at this!"), {
		captureId: "Ab12Cd34Ef56Gh",
		text: "look at this!",
	});

	assert.deepEqual(parseCaptureMessage("[Ab12Cd34Ef56Gh]   trimmed caption  "), {
		captureId: "Ab12Cd34Ef56Gh",
		text: "trimmed caption",
	});
});

test("parseCaptureMessage ignores non-capture messages and sprite shares", () => {
	assert.equal(parseCaptureMessage("hello world"), null);
	assert.equal(parseCaptureMessage("[short]"), null);
	assert.equal(parseCaptureMessage("Sprite: Hero #3 [Ab12Cd34Ef56Gh]"), null);
	assert.equal(parseCaptureMessage(null), null);
});

test("formatOutgoingMessage formats text, capture-only, and capture+text", () => {
	assert.equal(formatOutgoingMessage("hello", null), "hello");
	assert.equal(formatOutgoingMessage("", "Ab12Cd34Ef56Gh"), "[Ab12Cd34Ef56Gh]");
	assert.equal(formatOutgoingMessage("  ", "Ab12Cd34Ef56Gh"), "[Ab12Cd34Ef56Gh]");
	assert.equal(
		formatOutgoingMessage("check this out", "Ab12Cd34Ef56Gh"),
		"[Ab12Cd34Ef56Gh] check this out"
	);
});
