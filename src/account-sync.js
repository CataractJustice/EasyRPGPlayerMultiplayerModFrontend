import { getSpriteData, saveSpriteData } from "./api-sprite-data.js";

/**
 * Keeps the sprite tools a player saves (favorite custom frame sets, sprite
 * overrides) in their account, so they follow the player to another browser or
 * device. Guests have an account too, so they get the same.
 *
 * The copy in this browser (localStorage) is the one the page works with, so
 * everything keeps working without an account, offline, or with a server that
 * does not know the endpoint yet. This class only moves the copy to and from the
 * server:
 *  - once the account is known, the server's lists are fetched. For each list
 *    either the server's one replaces the local one (another device changed it),
 *    the local one goes up (this browser changed it, or the server has none), or
 *    the two are joined (both changed);
 *  - every local change goes up after a short pause, and when the page is hidden.
 *    Each list goes up with the version it is based on. If another device saved a
 *    newer one meanwhile (this page was open for long), the server refuses and
 *    sends its list, the two are joined and the result goes up.
 *
 * Per list, `account-sync:<kind>:<game>` in localStorage notes the account the
 * local copy was last in step with, the version the server had then and whether
 * there are changes not sent yet. A copy that was made with no account, or for
 * another account, is joined with the lists of the account in use the first time
 * they meet, so nothing a player made is lost on the way.
 */

// Wait after the last change before it is sent, so a burst of changes goes up once
const SEND_DELAY_MS = 600;
// Waits before trying again after a request failed, the last one is kept
const RETRY_DELAYS_MS = [15_000, 60_000, 300_000];
// How often in a row a list may be found changed by another device before it waits like after a failure
const MAX_CONFLICTS = 3;

// The server takes ids and sheet names as text of limited length without control characters
// (the same checks as sprite-data-validator.js there), so a list that has other is not sent whole.
export const MAX_ID_LENGTH = 40;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function isCleanText(value, maxLength) {
	return typeof value === "string" && value.length > 0 && value.length <= maxLength && !CONTROL_CHARACTERS.test(value);
}

/** Text with the control characters taken out (for names the player typed). */
export function withoutControlCharacters(text) {
	return String(text).replace(new RegExp(CONTROL_CHARACTERS.source, "g"), "");
}

function metaKey(kind, gameId) {
	return `account-sync:${kind}:${gameId}`;
}

function loadMeta(key) {
	try {
		const saved = JSON.parse(localStorage.getItem(key) || "null");
		if (saved && typeof saved === "object") {
			return {
				accountId: typeof saved.accountId === "string" ? saved.accountId : null,
				version: Number.isFinite(saved.version) ? saved.version : 0,
				dirty: saved.dirty === true
			};
		}
	} catch {
		// Unreadable: the list counts as never synced
	}
	return { accountId: null, version: 0, dirty: false };
}

function retryDelay(failures) {
	return RETRY_DELAYS_MS[Math.min(Math.max(failures, 1), RETRY_DELAYS_MS.length) - 1];
}

// The server will not take this request however often it is sent: no session, an older server
// without the endpoint
function endsSync(error) {
	return error?.status === 401 || error?.status === 403 || error?.status === 404;
}

// The server refused what was sent (a bug or a different version); sending it again will not help
function refused(error) {
	const status = error?.status;
	return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

export class AccountSpriteSync {
	#gameId;
	#accountId = null;
	// Nothing goes up before the server's lists were read, so a list the server has is never written over unseen
	#pulled = false;
	#stopped = false;
	#pullFailures = 0;
	#pullTimer = null;
	#lists = new Map();

	/** @param {string} gameId - The game whose lists are kept. */
	constructor(gameId) {
		this.#gameId = gameId;
		const flush = () => this.#flush();
		document.addEventListener("visibilitychange", () => {
			if (document.visibilityState === "hidden") flush();
		});
		window.addEventListener("pagehide", flush);
	}

	/**
	 * Registers a list to keep in the account.
	 *
	 * @param {string} kind - Its name on the server ("frame-sets", "sprite-overrides").
	 * @param {Object} handlers
	 * @param {() => object[]} handlers.read - The list as it is in this browser.
	 * @param {(items: object[]) => void} handlers.replace - Puts a list in place of the one in this
	 *   browser. It must not report it as a change.
	 * @param {(preferred: object[], other: object[]) => object[]} handlers.merge - Joins two lists: the
	 *   items of the first, then the ones only the second has. Where both have the same item, the
	 *   first one's is kept.
	 * @returns {{changed: () => void}} Call `changed()` after every change made in this browser.
	 */
	list(kind, { read, replace, merge }) {
		const key = metaKey(kind, this.#gameId);
		const list = { kind, key, read, replace, merge, meta: loadMeta(key), revision: 0, timer: null, failures: 0, conflicts: 0, pushing: false };
		this.#lists.set(kind, list);
		return { changed: () => this.#changed(list) };
	}

	/** Called once the account is known: reads the account's lists and brings both sides level. */
	start(accountId) {
		if (accountId === null || accountId === undefined || accountId === "") return;
		this.#accountId = String(accountId);
		this.#pull();
	}

	#canSend() {
		return this.#accountId !== null && this.#pulled && !this.#stopped;
	}

	#saveMeta(list, meta) {
		list.meta = meta;
		try {
			localStorage.setItem(list.key, JSON.stringify(meta));
		} catch {
			// localStorage unavailable: the notes last until the page is reloaded
		}
	}

	async #pull() {
		if (this.#stopped) return;
		let saved;
		try {
			saved = await getSpriteData(this.#gameId);
		} catch (error) {
			if (endsSync(error)) {
				this.#stopped = true;
				console.info("Sprite tools are not saved in the account:", error.message);
				return;
			}
			console.warn("Could not read the saved sprite tools from the server", error);
			this.#pullFailures++;
			clearTimeout(this.#pullTimer);
			this.#pullTimer = setTimeout(() => this.#pull(), retryDelay(this.#pullFailures));
			return;
		}
		this.#pulled = true;
		for (const list of this.#lists.values()) {
			this.#reconcile(list, saved[list.kind]);
		}
	}

	// Brings one list level with the server's copy of it (`remote` is {items, updatedAt}, or nothing)
	#reconcile(list, remote) {
		const accountId = this.#accountId;
		const { meta } = list;
		const local = list.read();
		const remoteItems = remote ? remote.items : null;
		const remoteVersion = remote ? remote.updatedAt : 0;

		let items = local;
		let send = false;
		if (meta.accountId === accountId) {
			if (!remoteItems) {
				// The server has nothing (it never arrived, or the server was reset)
				send = local.length > 0;
			} else if (meta.dirty) {
				// Changed here and not sent yet. If the server's list changed too, both changes are kept
				// (where both have the same item, the one changed here stays)
				if (remoteVersion !== meta.version) items = list.merge(local, remoteItems);
				send = true;
			} else if (remoteVersion !== meta.version) {
				// Changed on another device
				items = remoteItems;
			}
		} else if (!remoteItems) {
			send = local.length > 0;
		} else if (local.length === 0) {
			items = remoteItems;
		} else {
			items = list.merge(remoteItems, local);
			send = true;
		}

		if (items !== local) list.replace(items);
		if (send && remoteItems && JSON.stringify(list.read()) === JSON.stringify(remoteItems)) send = false;
		this.#saveMeta(list, { accountId, version: remoteVersion, dirty: send });
		if (send) this.#push(list);
	}

	#changed(list) {
		list.revision++;
		this.#saveMeta(list, { ...list.meta, dirty: true });
		this.#schedule(list, SEND_DELAY_MS);
	}

	#schedule(list, delay) {
		clearTimeout(list.timer);
		list.timer = null;
		if (!this.#canSend()) return;
		list.timer = setTimeout(() => {
			list.timer = null;
			this.#push(list);
		}, delay);
	}

	async #push(list, options) {
		if (list.pushing || !this.#canSend()) return;
		list.pushing = true;
		const revision = list.revision;
		try {
			// The server only takes it if nothing newer than the version this list is based on was saved
			const version = await saveSpriteData(this.#gameId, list.kind, list.read(), { ...options, baseVersion: list.meta.version });
			list.failures = 0;
			list.conflicts = 0;
			// Changed again while it went up: that change goes up next
			this.#saveMeta(list, { accountId: this.#accountId, version, dirty: list.revision !== revision });
			if (list.meta.dirty) this.#schedule(list, SEND_DELAY_MS);
		} catch (error) {
			if (error?.status === 409 && error.current && list.conflicts < MAX_CONFLICTS) {
				// Another device saved this list since this page read it: both changes are kept
				// (where both have the same item, the one changed here stays)
				list.conflicts++;
				list.replace(list.merge(list.read(), error.current.items));
				this.#saveMeta(list, { accountId: this.#accountId, version: error.current.updatedAt, dirty: true });
				this.#schedule(list, 0);
			} else if (endsSync(error)) {
				this.#stopped = true;
				console.info("Sprite tools are not saved in the account:", error.message);
			} else if (refused(error) && error.status !== 409) {
				// The next change tries again
				console.warn(`The server did not take the saved ${list.kind}`, error);
			} else {
				console.warn(`Could not save the ${list.kind} in the account`, error);
				list.failures++;
				// After the wait, a list found changed by another device is joined again
				list.conflicts = 0;
				this.#schedule(list, retryDelay(list.failures));
			}
		} finally {
			list.pushing = false;
		}
	}

	// The page is going away or hidden: what is waiting to go up goes now
	#flush() {
		if (!this.#canSend()) return;
		for (const list of this.#lists.values()) {
			if (!list.meta.dirty) continue;
			clearTimeout(list.timer);
			list.timer = null;
			this.#push(list, { keepalive: true });
		}
	}
}
