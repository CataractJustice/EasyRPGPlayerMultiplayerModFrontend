import { getApiBaseUrl } from "./config.js";

const USERNAME_CACHE_TTL_MS = 60_000;
const usernameCache = new Map();
const usernameRequests = new Map();

/**
 * Build the REST API URL for a single user lookup.
 *
 * @param {string|number} accountId - 64-bit account id.
 * @returns {string}
 */
function buildUserUrl(accountId) {
	const base = getApiBaseUrl();
	const id = encodeURIComponent(String(accountId));

	if (!base || base === "/") {
		return `/api/users/${id}`;
	}

	return `${base.replace(/\/$/, "")}/api/users/${id}`;
}

function buildUsersApiUrl(path) {
	const base = getApiBaseUrl();
	return !base || base === "/"
		? `/api/users${path}`
		: `${base.replace(/\/$/, "")}/api/users${path}`;
}

export async function searchUsersByName(name) {
	const query = String(name).trim();
	const response = await fetch(`${buildUsersApiUrl("/search")}?q=${encodeURIComponent(query)}`, {
		method: "GET",
		headers: { Accept: "application/json" }
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
	return Array.isArray(data?.users) ? data.users : [];
}

/**
 * Look up a user's public profile by their 64-bit account id.
 *
 * The server only exposes non-sensitive fields (id, username, accountType).
 * Guest accounts have a `null` username until they pick a display name.
 *
 * @param {string|number} accountId - The 64-bit account id, as returned by
 *   `EasyRPGMultiplayer.getAccountId()`.
 * @returns {Promise<{id: string, username: string|null, accountType: string}>}
 * @throws {Error} If the server responds with a non-2xx status.
 */
export async function fetchUsernameById(accountId) {
	const id = String(accountId);
	const cached = usernameCache.get(id);
	if (cached) {
		if (cached.expiresAt > Date.now()) {
			return cached.user;
		}
		usernameCache.delete(id);
	}

	const pending = usernameRequests.get(id);
	if (pending) {
		return pending;
	}

	let request;
	request = fetch(buildUserUrl(id), {
		method: "GET",
		headers: { Accept: "application/json" }
	}).then(async (response) => {
		if (!response.ok) {
			throw new Error(`Server returned ${response.status}`);
		}
		return response.json();
	}).then((user) => {
		if (
			usernameRequests.get(id) === request &&
			typeof user?.username === "string" &&
			user.username !== ""
		) {
			usernameCache.set(id, {
				user,
				expiresAt: Date.now() + USERNAME_CACHE_TTL_MS
			});
		}
		return user;
	}).finally(() => {
		if (usernameRequests.get(id) === request) {
			usernameRequests.delete(id);
		}
	});

	usernameRequests.set(id, request);
	return request;
}

export function invalidateUsernameById(accountId) {
	const id = String(accountId);
	usernameCache.delete(id);
	usernameRequests.delete(id);
}