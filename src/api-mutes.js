import { getApiBaseUrl } from "./config.js";

function buildMuteUrl(path) {
	const base = getApiBaseUrl();
	if (!base || base === "/") {
		return `/api${path}`;
	}
	return `${base.replace(/\/$/, "")}/api${path}`;
}

/**
 * Fetch the current user's muted players list.
 *
 * @returns {Promise<Array<{id: string, name: string|null, accountType: string|null, mutedAt: number}>>}
 */
export async function getMutes() {
	const response = await fetch(buildMuteUrl("/mutes"), {
		method: "GET",
		credentials: "include",
		headers: { Accept: "application/json" }
	});

	if (!response.ok) {
		const data = await response.json().catch(() => ({}));
		throw new Error(data?.error || `Server returned ${response.status}`);
	}

	const data = await response.json();
	return Array.isArray(data?.mutes) ? data.mutes : [];
}

/**
 * Mute a player by accountId.
 *
 * @param {string|number} accountId
 * @returns {Promise<{success: boolean}>}
 */
export async function addMute(accountId) {
	const response = await fetch(buildMuteUrl("/mutes/add"), {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify({ accountId: String(accountId) })
	});

	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
	return data;
}

/**
 * Unmute a player by accountId.
 *
 * @param {string|number} accountId
 * @returns {Promise<{success: boolean, removed?: boolean}>}
 */
export async function removeMute(accountId) {
	const response = await fetch(buildMuteUrl("/mutes/remove"), {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify({ accountId: String(accountId) })
	});

	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
	return data;
}
