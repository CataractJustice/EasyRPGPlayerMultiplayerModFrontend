import { getApiBaseUrl } from "./config.js";

/**
 * Build the REST API URL for the emoji index.
 *
 * @returns {string}
 */
function buildEmojiIndexUrl() {
	const base = getApiBaseUrl();
	if (!base || base === "/") {
		return "/api/emoji/index";
	}
	return `${base.replace(/\/$/, "")}/api/emoji/index`;
}

/**
 * Build the public image URL for an emoji relative path (relative to /emojis/).
 *
 * @param {string} relativePath
 * @returns {string}
 */
export function buildEmojiImageUrl(relativePath) {
	if (typeof relativePath !== "string" || !relativePath) {
		return "";
	}
	const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
	const encoded = normalized
		.split("/")
		.filter(Boolean)
		.map(encodeURIComponent)
		.join("/");
	return encoded ? `/emojis/${encoded}` : "";
}

/**
 * Fetch the emoji index from the server.
 *
 * @returns {Promise<Record<string, Record<string, string>>>}
 */
export async function fetchEmojiIndex() {
	const response = await fetch(buildEmojiIndexUrl(), {
		method: "GET",
		headers: { Accept: "application/json" },
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	const data = await response.json();
	return data && typeof data === "object" ? data : { all: {} };
}
