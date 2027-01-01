import { getApiBaseUrl } from "./config.js";

function syncRulesUrl(gameId) {
	const base = getApiBaseUrl();
	const prefix = !base || base === "/"
		? "/api"
		: `${base.replace(/\/$/, "")}/api`;
	return `${prefix}/sync-rules?game=${encodeURIComponent(gameId)}`;
}

async function readResponse(response) {
	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(data?.error || `Server returned ${response.status}`);
	}
	return data;
}

export async function fetchServerSyncRules(gameId) {
	const response = await fetch(syncRulesUrl(gameId), {
		method: "GET",
		credentials: "include",
		headers: { Accept: "application/json" },
		cache: "no-store",
	});
	const data = await readResponse(response);
	if (
		(data.rules !== null && (!data.rules || typeof data.rules !== "object")) ||
		!Number.isSafeInteger(data.updatedAt) || data.updatedAt < 0
	) {
		throw new Error("Server returned an invalid sync-rules response.");
	}
	return { rules: data.rules, updatedAt: data.updatedAt };
}

export async function uploadServerSyncRules(gameId, rules) {
	const response = await fetch(syncRulesUrl(gameId), {
		method: "POST",
		credentials: "include",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json",
		},
		body: JSON.stringify({ rules }),
	});
	const data = await readResponse(response);
	if (
		!data.rules || typeof data.rules !== "object" ||
		!Number.isSafeInteger(data.updatedAt) || data.updatedAt < 1
	) {
		throw new Error("Server returned an invalid sync-rules response.");
	}
	return { rules: data.rules, updatedAt: data.updatedAt };
}
