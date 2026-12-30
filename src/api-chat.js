import { getApiBaseUrl } from "./config.js";

/**
 * Fetch paginated global chat history for a game.
 *
 * @param {string} gameId
 * @param {{ before?: number|null, limit?: number }} [options]
 * @returns {Promise<{ messages: Array<object>, hasMore: boolean }>}
 */
export async function fetchGlobalChatHistory(gameId, { before = null, limit = 50 } = {}) {
	if (!gameId) {
		return { messages: [], hasMore: false };
	}

	const params = new URLSearchParams({
		game: String(gameId),
		limit: String(limit),
	});
	if (before !== null && before !== undefined) {
		params.set("before", String(before));
	}

	const base = getApiBaseUrl();
	const url = !base || base === "/"
		? `/api/chat/history?${params}`
		: `${base.replace(/\/$/, "")}/api/chat/history?${params}`;

	const response = await fetch(url, {
		headers: { Accept: "application/json" },
		credentials: "include",
	});

	if (!response.ok) {
		throw new Error(`Failed to fetch chat history: ${response.status}`);
	}

	const data = await response.json();
	return {
		messages: Array.isArray(data?.messages) ? data.messages : [],
		hasMore: Boolean(data?.hasMore),
	};
}
