export const DEFAULT_MAX_RENDERED_MESSAGES = 300;
export const DEFAULT_HISTORY_BATCH_SIZE = 50;

/**
 * In-memory cache and sliding DOM window manager for chat messages.
 *
 * Stores all loaded history and live messages locally so scrolling up/down
 * loads and unloads DOM nodes seamlessly without re-fetching pages that were
 * already downloaded.
 */
export class ChatHistoryStore {
	#entries = [];
	#seenServerIds = new Set();
	#oldestServerId = null;
	#hasMoreFromServer = false;
	#windowStart = 0;
	#windowEnd = 0;
	#maxRendered;
	#batchSize;
	#detachedBackup = null;

	constructor({
		maxRendered = DEFAULT_MAX_RENDERED_MESSAGES,
		batchSize = DEFAULT_HISTORY_BATCH_SIZE,
	} = {}) {
		this.#maxRendered = Math.max(10, maxRendered);
		this.#batchSize = Math.max(1, batchSize);
	}

	get totalCount() {
		return this.#entries.length;
	}

	get renderedCount() {
		return this.#windowEnd - this.#windowStart;
	}

	get windowStart() {
		return this.#windowStart;
	}

	get windowEnd() {
		return this.#windowEnd;
	}

	get oldestServerId() {
		return this.#oldestServerId;
	}

	get hasMoreFromServer() {
		return this.#hasMoreFromServer;
	}

	get isDetached() {
		return this.#detachedBackup !== null;
	}

	get isAtPresentWindow() {
		return this.#detachedBackup === null && this.#windowEnd >= this.#entries.length;
	}

	get hasOlderCached() {
		return this.#windowStart > 0;
	}

	get hasNewerCached() {
		return this.#windowEnd < this.#entries.length;
	}

	/**
	 * Prepend a page of server history messages (chronological: oldest -> newest).
	 * Deduplicates by server message id so pages are never duplicated.
	 *
	 * @param {Array<object>} messages
	 * @param {boolean} hasMore
	 * @returns {Array<object>} Newly added normalized entries
	 */
	prependHistory(messages, hasMore) {
		this.#hasMoreFromServer = Boolean(hasMore);
		if (!Array.isArray(messages) || messages.length === 0) {
			return [];
		}

		const added = [];
		for (const msg of messages) {
			if (!msg || typeof msg.message !== "string") {
				continue;
			}
			if (msg.id != null) {
				if (this.#seenServerIds.has(msg.id)) {
					continue;
				}
				this.#seenServerIds.add(msg.id);
				if (this.#oldestServerId === null || msg.id < this.#oldestServerId) {
					this.#oldestServerId = msg.id;
				}
			}
			added.push({
				kind: "chat",
				data: {
					...msg,
					isGlobal: true,
				},
			});
		}

		if (added.length === 0) {
			return [];
		}

		this.#entries = added.concat(this.#entries);
		this.#windowStart += added.length;
		this.#windowEnd += added.length;
		return added;
	}

	/**
	 * Append a live chat or system entry at the end of the local store.
	 * When viewing a detached historical jump window, appends to the backed-up
	 * live timeline so returning to present preserves live messages.
	 *
	 * @param {object} entry
	 */
	appendEntry(entry) {
		if (this.#detachedBackup !== null) {
			this.#detachedBackup.entries.push(entry);
			return;
		}
		this.#entries.push(entry);
	}

	/**
	 * Advance the rendered window by 1 when a live entry is appended at the bottom.
	 *
	 * @returns {{ trimTopCount: number }}
	 */
	advanceLiveWindow() {
		this.#windowEnd = this.#entries.length;
		let trimTopCount = 0;
		if (this.#windowEnd - this.#windowStart > this.#maxRendered) {
			trimTopCount = (this.#windowEnd - this.#windowStart) - this.#maxRendered;
			this.#windowStart += trimTopCount;
		}
		return { trimTopCount };
	}

	/**
	 * Take the next older batch from the local cache and compute how many
	 * bottom DOM nodes to unload.
	 *
	 * @returns {{ items: Array<object>, trimBottomCount: number } | null}
	 */
	takeOlderBatch() {
		if (this.#windowStart <= 0) {
			return null;
		}
		const nextStart = Math.max(0, this.#windowStart - this.#batchSize);
		const items = this.#entries.slice(nextStart, this.#windowStart);
		const nextEnd = Math.min(this.#windowEnd, nextStart + this.#maxRendered);
		const trimBottomCount = this.#windowEnd - nextEnd;

		this.#windowStart = nextStart;
		this.#windowEnd = nextEnd;
		return { items, trimBottomCount };
	}

	/**
	 * Take the next newer batch from the local cache and compute how many
	 * top DOM nodes to unload.
	 *
	 * @returns {{ items: Array<object>, trimTopCount: number } | null}
	 */
	takeNewerBatch() {
		if (this.#windowEnd >= this.#entries.length) {
			return null;
		}
		const nextEnd = Math.min(this.#entries.length, this.#windowEnd + this.#batchSize);
		const items = this.#entries.slice(this.#windowEnd, nextEnd);
		const nextStart = Math.max(this.#windowStart, nextEnd - this.#maxRendered);
		const trimTopCount = nextStart - this.#windowStart;

		this.#windowStart = nextStart;
		this.#windowEnd = nextEnd;
		return { items, trimTopCount };
	}

	/**
	 * Reset the rendered window to the latest `maxRendered` entries,
	 * restoring the live timeline if currently in a detached historical jump.
	 *
	 * @returns {Array<object>}
	 */
	resetWindowToPresent() {
		if (this.#detachedBackup !== null) {
			this.#entries = this.#detachedBackup.entries;
			this.#seenServerIds = this.#detachedBackup.seenServerIds;
			this.#oldestServerId = this.#detachedBackup.oldestServerId;
			this.#hasMoreFromServer = this.#detachedBackup.hasMoreFromServer;
			this.#detachedBackup = null;
		}
		const nextStart = Math.max(0, this.#entries.length - this.#maxRendered);
		const nextEnd = this.#entries.length;
		this.#windowStart = nextStart;
		this.#windowEnd = nextEnd;
		return this.#entries.slice(nextStart, nextEnd);
	}

	/**
	 * Switch into a detached window around an older historical target,
	 * preserving the live timeline for `resetWindowToPresent()`.
	 *
	 * @param {Array<object>} messages
	 * @param {boolean} hasMore
	 * @returns {Array<object>}
	 */
	enterDetachedWindow(messages, hasMore) {
		if (this.#detachedBackup === null) {
			this.#detachedBackup = {
				entries: this.#entries,
				seenServerIds: this.#seenServerIds,
				oldestServerId: this.#oldestServerId,
				hasMoreFromServer: this.#hasMoreFromServer,
			};
		}
		this.#entries = [];
		this.#seenServerIds = new Set();
		this.#oldestServerId = null;
		this.#hasMoreFromServer = Boolean(hasMore);
		this.#windowStart = 0;
		this.#windowEnd = 0;
		this.prependHistory(messages, hasMore);
		this.#windowStart = 0;
		this.#windowEnd = this.#entries.length;
		return this.#entries;
	}

	/**
	 * Find the index of the most recent entry matching `predicate`.
	 *
	 * @param {(entry: object) => boolean} predicate
	 * @returns {number}
	 */
	findEntryIndex(predicate) {
		for (let i = this.#entries.length - 1; i >= 0; i--) {
			if (predicate(this.#entries[i])) {
				return i;
			}
		}
		return -1;
	}

	/**
	 * Ensure the entry at `index` is inside the rendered window.
	 *
	 * @param {number} index
	 * @returns {{ alreadyRendered: boolean, items: Array<object>|null } | null}
	 */
	focusEntryAt(index) {
		if (!Number.isInteger(index) || index < 0 || index >= this.#entries.length) {
			return null;
		}
		if (index >= this.#windowStart && index < this.#windowEnd) {
			return { alreadyRendered: true, items: null };
		}
		const half = Math.floor(this.#maxRendered / 2);
		const nextStart = Math.max(0, Math.min(index - half, this.#entries.length - this.#maxRendered));
		const nextEnd = Math.min(this.#entries.length, nextStart + this.#maxRendered);
		this.#windowStart = nextStart;
		this.#windowEnd = nextEnd;
		return {
			alreadyRendered: false,
			items: this.#entries.slice(nextStart, nextEnd),
		};
	}

	clear() {
		this.#entries = [];
		this.#seenServerIds.clear();
		this.#oldestServerId = null;
		this.#hasMoreFromServer = false;
		this.#windowStart = 0;
		this.#windowEnd = 0;
		this.#detachedBackup = null;
	}
}
