import { test } from "node:test";
import assert from "node:assert/strict";
import { isContinuation, GROUP_WINDOW_MS } from "../src/chat-grouping.js";

const msg = (authorId, createdAt, global = "true", personal = "false") => ({ authorId, createdAt: String(createdAt), global, personal });

test("same author, scope and within minutes continues", () => {
	assert.equal(isContinuation(msg("1", 1000), msg("1", 61000)), true);
});

test("another author, another scope or a long pause starts a new group", () => {
	assert.equal(isContinuation(msg("1", 1000), msg("2", 2000)), false);
	assert.equal(isContinuation(msg("1", 1000), msg("1", 2000, "false")), false);
	assert.equal(isContinuation(msg("1", 1000), msg("1", 1000 + GROUP_WINDOW_MS + 1)), false);
	assert.equal(isContinuation(null, msg("1", 1000)), false);
	assert.equal(isContinuation(msg("1", 1000), { authorId: "1", global: "true", personal: "false" }), false);
});
