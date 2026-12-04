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
 * Fetch the list of players for a given scope.
 *
 * @param {'game'|'map'} scope - "game" for every player in the game, "map" for
 *   players in a single map.
 * @param {number|null} [mapId] - Current map id, required when scope is "map".
 * @param {string|null} [game] - Game id; defaults to the current game.
 * @returns {Promise<Array<{id: string, name: string|null}>>}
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
 * Fetch the current user's friend list.
 *
 * There is no friends system on the server yet, so this always resolves with
 * an empty list. The shape is stable so a real implementation can be dropped
 * in without touching callers.
 *
 * @returns {Promise<Array<{id: string, name: string|null}>>}
 */
export async function getFriendList() {
	const base = getApiBaseUrl();
	const url = !base || base === "/"
		? "/api/friends"
		: `${base.replace(/\/$/, "")}/api/friends`;

	try {
		const response = await fetch(url, {
			method: "GET",
			headers: { Accept: "application/json" }
		});

		if (!response.ok) {
			return [];
		}

		const data = await response.json();
		return Array.isArray(data?.friends) ? data.friends : [];
	} catch {
		return [];
	}
}
