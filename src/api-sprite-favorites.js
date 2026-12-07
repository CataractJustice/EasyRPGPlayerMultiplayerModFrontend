import { getApiBaseUrl } from "./config.js";

function buildSpriteFavoritesUrl(query = "") {
	const base = getApiBaseUrl();
	const path = `/api/sprite-favorites${query}`;
	if (!base || base === "/") {
		return path;
	}
	return `${base.replace(/\/$/, "")}${path}`;
}

/**
 * Fetch the favorite sprites saved for the current account within a game.
 *
 * Requires an authenticated session (guest or registered); the browser sends
 * the auth cookie automatically for same-origin requests.
 *
 * @param {string} gameId - Game id
 * @returns {Promise<Array<{sheet: string, spriteIndex: number}>>}
 */
export async function getSpriteFavorites(gameId) {
	const url = buildSpriteFavoritesUrl(`?gameId=${encodeURIComponent(gameId)}`);

	const response = await fetch(url, {
		method: "GET",
		headers: { Accept: "application/json" },
		credentials: "include"
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	const data = await response.json();
	return Array.isArray(data?.favorites) ? data.favorites : [];
}

/**
 * Save a favorite sprite for the current account within a game.
 *
 * @param {string} gameId - Game id
 * @param {string} sheet - Sprite sheet name (no extension)
 * @param {number} spriteIndex - Character index (0-7)
 * @returns {Promise<{success: boolean}>}
 */
export async function saveSpriteFavorite(gameId, sheet, spriteIndex) {
	const url = buildSpriteFavoritesUrl();

	const response = await fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		credentials: "include",
		body: JSON.stringify({ gameId, sheet, spriteIndex })
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	return response.json();
}

/**
 * Remove a saved favorite sprite from the current account within a game.
 *
 * @param {string} gameId - Game id
 * @param {string} sheet - Sprite sheet name (no extension)
 * @param {number} spriteIndex - Character index (0-7)
 * @returns {Promise<{success: boolean}>}
 */
export async function removeSpriteFavorite(gameId, sheet, spriteIndex) {
	const url = buildSpriteFavoritesUrl();

	const response = await fetch(url, {
		method: "DELETE",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		credentials: "include",
		body: JSON.stringify({ gameId, sheet, spriteIndex })
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	return response.json();
}
