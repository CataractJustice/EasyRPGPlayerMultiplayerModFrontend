import { getApiBaseUrl } from "./config.js";

/**
 * Fetch the list of captures (screenshots) saved for the current account
 * within a specific game. Captures are returned newest first.
 *
 * Requires an authenticated session (guest or registered); the browser sends
 * the auth cookie automatically for same-origin requests.
 *
 * @param {string} gameId - Game id
 * @returns {Promise<Array<{captureId: string, gameId: string, createdAt: number}>>}
 */
export async function getSavedCaptures(gameId) {
	const base = getApiBaseUrl();
	const query = `?game=${encodeURIComponent(gameId)}`;
	const url = !base || base === "/"
		? `/api/captures${query}`
		: `${base.replace(/\/$/, "")}/api/captures${query}`;

	const response = await fetch(url, {
		method: "GET",
		headers: { Accept: "application/json" },
		credentials: "include"
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	const data = await response.json();
	return Array.isArray(data?.captures) ? data.captures : [];
}

/**
 * Save an existing capture reference for the current account.
 *
 * The binary must already exist on the server (e.g. a capture embedded in
 * chat). Duplicate saves are ignored by the server.
 *
 * @param {string} captureId - 14-character capture identifier
 * @param {string} gameId - Game id
 * @returns {Promise<{success: boolean}>}
 */
export async function saveCapture(captureId, gameId) {
	const base = getApiBaseUrl();
	const query = `?game=${encodeURIComponent(gameId)}`;
	const url = !base || base === "/"
		? `/api/captures/${encodeURIComponent(captureId)}${query}`
		: `${base.replace(/\/$/, "")}/api/captures/${encodeURIComponent(captureId)}${query}`;

	const response = await fetch(url, {
		method: "POST",
		headers: { Accept: "application/json" },
		credentials: "include"
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	return response.json();
}

/**
 * Remove a saved capture reference from the current account.
 *
 * Only removes the saved reference; the underlying binary is kept so existing
 * chat embeds keep rendering.
 *
 * @param {string} captureId - 14-character capture identifier
 * @param {string} gameId - Game id
 * @returns {Promise<{success: boolean}>}
 */
export async function deleteCapture(captureId, gameId) {
	const base = getApiBaseUrl();
	const query = `?game=${encodeURIComponent(gameId)}`;
	const url = !base || base === "/"
		? `/api/captures/${encodeURIComponent(captureId)}${query}`
		: `${base.replace(/\/$/, "")}/api/captures/${encodeURIComponent(captureId)}${query}`;

	const response = await fetch(url, {
		method: "DELETE",
		headers: { Accept: "application/json" },
		credentials: "include"
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	return response.json();
}