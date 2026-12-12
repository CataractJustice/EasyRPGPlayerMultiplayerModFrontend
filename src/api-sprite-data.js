import { getApiBaseUrl } from "./config.js";

function buildSpriteDataUrl(query = "") {
	const base = getApiBaseUrl();
	const path = `/api/sprite-data${query}`;
	if (!base || base === "/") {
		return path;
	}
	return `${base.replace(/\/$/, "")}${path}`;
}

/**
 * A request the server did not accept; `status` is the HTTP status. For 409 (another device
 * saved a newer list) `current` is the list the server has: {items, updatedAt}.
 */
export class SpriteDataError extends Error {
	constructor(status, current = null) {
		super(`Server returned ${status}`);
		this.status = status;
		this.current = current;
	}
}

/**
 * Fetch the sprite tools saved in the current account for a game: the favorite
 * custom frame sets ("frame-sets") and the sprite overrides ("sprite-overrides").
 *
 * Needs a signed in session (guest or registered); the browser sends the auth
 * cookie with the request.
 *
 * @param {string} gameId - Game id
 * @returns {Promise<Object<string, {items: object[], updatedAt: number}>>} only the
 *   kinds that were saved
 */
export async function getSpriteData(gameId) {
	const response = await fetch(buildSpriteDataUrl(`?gameId=${encodeURIComponent(gameId)}`), {
		method: "GET",
		headers: { Accept: "application/json" },
		credentials: "include"
	});

	if (!response.ok) {
		throw new SpriteDataError(response.status);
	}

	let data;
	try {
		data = await response.json();
	} catch {
		// A server without this endpoint may answer with a page instead
		throw new SpriteDataError(404);
	}
	const saved = {};
	for (const [kind, entry] of Object.entries(data ?? {})) {
		if (Array.isArray(entry?.items) && Number.isFinite(entry.updatedAt)) {
			saved[kind] = { items: entry.items, updatedAt: entry.updatedAt };
		}
	}
	return saved;
}

/**
 * Save one list of sprite tools in the current account, replacing the list that
 * was there.
 *
 * @param {string} gameId - Game id
 * @param {string} kind - "frame-sets" or "sprite-overrides"
 * @param {object[]} items - The whole list
 * @param {Object} [options]
 * @param {number} [options.baseVersion] - The version of the list this one was made from (0 when
 *   the server had none). If the server has a newer one, it is not replaced: the error has status
 *   409 and carries the server's list.
 * @param {boolean} [options.keepalive] - Lets the request finish while the page is being closed
 * @returns {Promise<number>} The version the server gave the list
 */
export async function saveSpriteData(gameId, kind, items, { baseVersion, keepalive = false } = {}) {
	const body = { gameId, kind, items };
	if (Number.isSafeInteger(baseVersion) && baseVersion >= 0) {
		body.baseVersion = baseVersion;
	}

	const response = await fetch(buildSpriteDataUrl(), {
		method: "PUT",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		credentials: "include",
		keepalive,
		body: JSON.stringify(body)
	});

	if (response.status === 409) {
		let current = null;
		try {
			const data = await response.json();
			if (Array.isArray(data?.items) && Number.isFinite(data?.updatedAt)) {
				current = { items: data.items, updatedAt: data.updatedAt };
			}
		} catch {
			// No usable list in the answer
		}
		throw new SpriteDataError(409, current);
	}

	if (!response.ok) {
		throw new SpriteDataError(response.status);
	}

	const data = await response.json();
	if (!Number.isFinite(data?.updatedAt)) {
		throw new SpriteDataError(response.status);
	}
	return data.updatedAt;
}
