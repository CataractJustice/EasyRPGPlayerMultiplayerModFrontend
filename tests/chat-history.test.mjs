import test from "node:test";
import assert from "node:assert/strict";

import { ChatHistoryStore } from "../src/chat-history.js";
import { parseReplyMessage, formatReplyMessage } from "../src/reply-message.js";

function makeHistoryPage(startId, count) {
	return Array.from({ length: count }, (_, i) => ({
		id: startId + i,
		author: `User${startId + i}`,
		message: `msg-${startId + i}`,
		createdAt: (startId + i) * 1000,
	}));
}

test("ChatHistoryStore deduplicates history and windows DOM load/unload", () => {
	const store = new ChatHistoryStore({ maxRendered: 10, batchSize: 4 });

	// Initial page: ids 21..30 (10 messages)
	const added1 = store.prependHistory(makeHistoryPage(21, 10), true);
	assert.equal(added1.length, 10);
	assert.equal(store.oldestServerId, 21);
	assert.equal(store.hasMoreFromServer, true);

	// Re-sending overlapping ids should not duplicate
	const dupes = store.prependHistory(makeHistoryPage(25, 6), true);
	assert.equal(dupes.length, 0);
	assert.equal(store.totalCount, 10);

	// Intro message appended after history
	store.appendEntry({ kind: "system", message: "info", createdAt: 99999 });
	assert.equal(store.totalCount, 11);

	const initialWindow = store.resetWindowToPresent();
	assert.equal(initialWindow.length, 10);
	assert.equal(store.windowStart, 1);
	assert.equal(store.windowEnd, 11);
	assert.equal(store.hasOlderCached, true);
	assert.equal(store.isAtPresentWindow, true);

	// Scroll up into local cache (entry 0)
	const olderFromCache = store.takeOlderBatch();
	assert.equal(olderFromCache.items.length, 1);
	assert.equal(olderFromCache.trimBottomCount, 1);
	assert.equal(store.windowStart, 0);
	assert.equal(store.windowEnd, 10);
	assert.equal(store.isAtPresentWindow, false);

	// Fetch next page from server: ids 11..20
	const added2 = store.prependHistory(makeHistoryPage(11, 10), false);
	assert.equal(added2.length, 10);
	assert.equal(store.oldestServerId, 11);
	assert.equal(store.hasMoreFromServer, false);
	assert.equal(store.windowStart, 10);
	assert.equal(store.windowEnd, 20);

	// Scroll up through local cache
	const batchUp = store.takeOlderBatch();
	assert.equal(batchUp.items.length, 4);
	assert.equal(batchUp.trimBottomCount, 4);
	assert.equal(store.windowStart, 6);
	assert.equal(store.windowEnd, 16);

	// Scroll back down through local cache
	const batchDown = store.takeNewerBatch();
	assert.equal(batchDown.items.length, 4);
	assert.equal(batchDown.trimTopCount, 4);
	assert.equal(store.windowStart, 10);
	assert.equal(store.windowEnd, 20);

	// Jump to present restores latest 10 entries
	const present = store.resetWindowToPresent();
	assert.equal(present.length, 10);
	assert.equal(store.windowStart, 11);
	assert.equal(store.windowEnd, 21);
	assert.equal(store.isAtPresentWindow, true);
});

test("ChatHistoryStore detached aroundId jump preserves live timeline on resetWindowToPresent", () => {
	const store = new ChatHistoryStore({ maxRendered: 10, batchSize: 4 });
	store.prependHistory(makeHistoryPage(91, 10), true);
	store.resetWindowToPresent();

	// Jump to an old detached window around id 5
	const detached = store.enterDetachedWindow(makeHistoryPage(3, 5), true);
	assert.equal(detached.length, 5);
	assert.equal(store.isDetached, true);
	assert.equal(store.isAtPresentWindow, false);
	assert.equal(store.oldestServerId, 3);

	// Live message arrives while viewing old history
	store.appendEntry({ kind: "chat", data: { id: null, author: "Live", message: "hi", createdAt: 999999 } });

	// Jumping back to present restores the live timeline including the new live message
	const restored = store.resetWindowToPresent();
	assert.equal(store.isDetached, false);
	assert.equal(store.isAtPresentWindow, true);
	assert.equal(restored.length, 10);
	assert.equal(restored[restored.length - 1].data.message, "hi");
});

test("reply-message formats compact id replies and parses authoritative wire replies", () => {
	assert.equal(
		formatReplyMessage({ id: 42, author: "Alice", snippet: "hello" }, "world"),
		"[reply:42] world"
	);
	assert.deepEqual(parseReplyMessage("[reply:42|Alice|hello] world"), {
		ref: "id:42",
		replyToId: 42,
		author: "Alice",
		snippet: "hello",
		body: "world",
	});
});
