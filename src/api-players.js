import { getApiBaseUrl } from "./config.js";

/**
 * Build the REST API URL for player counts.
 *
 * @param {string|null} game
 * @returns {string}
 */
function buildApiUrl(game) {
	const base = getApiBaseUrl();
	const query = game ? `?game=${encodeURIComponent(game)}` : "";

	if (!base || base === "/") {
		return `/api/players${query}`;
	}

	return `${base.replace(/\/$/, "")}/api/players${query}`;
}

/**
 * Fetch player counts from the server.
 *
 * @param {string|null} game
 * @returns {Promise<{total: number, games?: Record<string, number>}>}
 */
export async function fetchPlayerCounts(game = null) {
	const response = await fetch(buildApiUrl(game), {
		method: "GET",
		headers: { Accept: "application/json" }
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	return response.json();
}

/**
 * Fetch historical total player counts for the given time period.
 *
 * @param {'2h'|'24h'|'1w'} [period="24h"]
 * @returns {Promise<{period: string, bucketMs: number, average: number, points: Array<{t: number, count: number, avg: number}>}>}
 */
export async function fetchPlayerCountHistory(period = "24h") {
	const base = getApiBaseUrl();
	const query = `?period=${encodeURIComponent(period)}`;
	const url = !base || base === "/"
		? `/api/players/history${query}`
		: `${base.replace(/\/$/, "")}/api/players/history${query}`;

	const response = await fetch(url, {
		method: "GET",
		headers: { Accept: "application/json" }
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	return response.json();
}

/**
 * Fetch the list of players for a given scope.
 *
 * @param {'game'|'map'} scope - "game" for every player in the game, "map" for
 *   players in a single map.
 * @param {number|null} [mapId] - Current map id, required when scope is "map".
 * @param {string|null} [game] - Game id; defaults to the current game.
 * @returns {Promise<Array<{id: string, name: string|null, accountType: string}>>}
 */
export async function getPlayerList(scope = "game", mapId = null, game = null) {
	const base = getApiBaseUrl();
	const resolvedGame = game ?? (typeof window !== "undefined" ? window.gameId : null) ?? null;
	const params = new URLSearchParams();
	params.set("scope", scope === "map" ? "map" : "game");
	if (resolvedGame) {
		params.set("game", resolvedGame);
	}
	if (scope === "map" && mapId !== null && mapId !== undefined) {
		params.set("mapId", String(mapId));
	}

	const query = params.toString();
	const url = !base || base === "/"
		? `/api/players/list${query ? `?${query}` : ""}`
		: `${base.replace(/\/$/, "")}/api/players/list${query ? `?${query}` : ""}`;

	const response = await fetch(url, {
		method: "GET",
		headers: { Accept: "application/json" }
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	const data = await response.json();
	return Array.isArray(data?.players) ? data.players : [];
}

/**
 * Fetch the current user's temporary party state and pending invitations.
 *
 * @param {string|null} [game]
 * @returns {Promise<{selfId: string|null, isInParty: boolean, isLeader: boolean, members: Array, invites: Array}>}
 */
export async function getPartyState(game = null) {
	const base = getApiBaseUrl();
	const resolvedGame = game ?? (typeof window !== "undefined" ? window.gameId : null) ?? null;
	const params = new URLSearchParams();
	if (resolvedGame) {
		params.set("game", resolvedGame);
	}
	const query = params.toString();
	const url = !base || base === "/"
		? `/api/party/state${query ? `?${query}` : ""}`
		: `${base.replace(/\/$/, "")}/api/party/state${query ? `?${query}` : ""}`;

	const response = await fetch(url, {
		method: "GET",
		credentials: "include",
		headers: { Accept: "application/json" }
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	return response.json();
}

/**
 * Fetch the current user's friends and friend requests.
 *
 * Returns three lists: accepted friends, outgoing requests and incoming
 * requests. Each entry is { id, name, accountType, online }. Online entries
 * are sorted first by the server.
 *
 * @returns {Promise<{friends: Array, outgoing: Array, incoming: Array}>}
 */
export async function getFriends() {
	const base = getApiBaseUrl();
	const url = !base || base === "/"
		? "/api/friends"
		: `${base.replace(/\/$/, "")}/api/friends`;

	const response = await fetch(url, {
		method: "GET",
		credentials: "include",
		headers: { Accept: "application/json" }
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	const data = await response.json();
	return {
		friends: Array.isArray(data?.friends) ? data.friends : [],
		outgoing: Array.isArray(data?.outgoing) ? data.outgoing : [],
		incoming: Array.isArray(data?.incoming) ? data.incoming : []
	};
}

export async function getFriendLocation(accountId, game) {
	const base = getApiBaseUrl();
	const path = `/api/friends/${encodeURIComponent(String(accountId))}/location?game=${encodeURIComponent(String(game ?? ""))}`;
	const url = !base || base === "/"
		? path
		: `${base.replace(/\/$/, "")}${path}`;
	const response = await fetch(url, {
		credentials: "include",
		headers: { Accept: "application/json" }
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
	return data;
}

export async function getPublicFriends(accountId) {
	const base = getApiBaseUrl();
	const path = `/api/users/${encodeURIComponent(String(accountId))}/friends`;
	const url = !base || base === "/"
		? path
		: `${base.replace(/\/$/, "")}${path}`;
	const response = await fetch(url, {
		method: "GET",
		headers: { Accept: "application/json" }
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
	return {
		user: data.user,
		friends: Array.isArray(data?.friends) ? data.friends : []
	};
}

/**
 * Send a friend request to another account.
 *
 * @param {string|number} accountId
 * @returns {Promise<void>}
 */
export async function sendFriendRequest(accountId) {
	const base = getApiBaseUrl();
	const url = !base || base === "/"
		? "/api/friends/request"
		: `${base.replace(/\/$/, "")}/api/friends/request`;

	const response = await fetch(url, {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify({ accountId: String(accountId) })
	});

	if (!response.ok) {
		const data = await response.json().catch(() => ({}));
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
}

/**
 * Accept or decline an incoming friend request.
 *
 * @param {string|number} accountId - The requester's account id.
 * @param {boolean} accept
 * @returns {Promise<void>}
 */
export async function respondFriendRequest(accountId, accept) {
	const base = getApiBaseUrl();
	const url = !base || base === "/"
		? "/api/friends/respond"
		: `${base.replace(/\/$/, "")}/api/friends/respond`;

	const response = await fetch(url, {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify({ accountId: String(accountId), accept: !!accept })
	});

	if (!response.ok) {
		const data = await response.json().catch(() => ({}));
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
}

/**
 * Remove a friend or cancel an outgoing request.
 *
 * @param {string|number} accountId
 * @returns {Promise<void>}
 */
export async function removeFriend(accountId) {
	const base = getApiBaseUrl();
	const url = !base || base === "/"
		? "/api/friends/remove"
		: `${base.replace(/\/$/, "")}/api/friends/remove`;

	const response = await fetch(url, {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify({ accountId: String(accountId) })
	});

	if (!response.ok) {
		const data = await response.json().catch(() => ({}));
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
}

/**
 * Backwards-compatible helper returning only the accepted friends list.
 *
 * @returns {Promise<Array<{id: string, name: string|null, accountType: string, online: boolean}>>}
 */
export async function getFriendList() {
	const { friends } = await getFriends();
	return friends;
}
