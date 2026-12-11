import { getApiBaseUrl } from "./config.js";

function buildBanUrl(path) {
	const base = getApiBaseUrl();
	if (!base || base === "/") {
		return `/api${path}`;
	}
	return `${base.replace(/\/$/, "")}/api${path}`;
}

/**
 * Fetch the list of banned accounts and IPs (moderator/admin only).
 *
 * @returns {Promise<{accounts: Array, ips: Array}>}
 */
export async function fetchBans() {
	const response = await fetch(buildBanUrl("/bans"), {
		method: "GET",
		credentials: "include",
		headers: { Accept: "application/json" }
	});

	if (!response.ok) {
		const data = await response.json().catch(() => ({}));
		throw new Error(data?.error || `Server returned ${response.status}`);
	}

	const data = await response.json();
	return {
		accounts: Array.isArray(data?.accounts) ? data.accounts : [],
		ips: Array.isArray(data?.ips) ? data.ips : []
	};
}

/**
 * Ban a player by accountId, connectionId, or username (moderator/admin only).
 *
 * @param {Object} target
 * @param {string|number|null} [target.accountId]
 * @param {number|null} [target.connectionId]
 * @param {string|null} [target.username]
 * @param {string|null} [target.game]
 * @param {string|null} [target.reason]
 * @param {number|null} [target.expiresAt]
 * @returns {Promise<Object>}
 */
export async function banPlayer(target) {
	const response = await fetch(buildBanUrl("/bans/account"), {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify(target)
	});

	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
	return data;
}

/**
 * Unban an account or IP (moderator/admin only).
 *
 * @param {{ accountId?: string|number, ip?: string }} target
 * @returns {Promise<{success: boolean}>}
 */
export async function unbanPlayer(target) {
	const response = await fetch(buildBanUrl("/bans/unban"), {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify(target)
	});

	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
	return data;
}
