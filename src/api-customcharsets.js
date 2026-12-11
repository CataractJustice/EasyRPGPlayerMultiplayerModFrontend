import { getApiBaseUrl } from "./config.js";

/**
 * Build the REST API URL for the custom charsets index.
 *
 * @returns {string}
 */
function buildCustomCharsetsUrl() {
	const base = getApiBaseUrl();
	if (!base || base === "/") {
		return "/api/customcharsets";
	}
	return `${base.replace(/\/$/, "")}/api/customcharsets`;
}

/**
 * Fetch the custom charsets index from the server.
 *
 * @returns {Promise<Record<string, string>>} Map of sheet name to filename.
 */
export async function fetchCustomCharsets() {
	const response = await fetch(buildCustomCharsetsUrl(), {
		method: "GET",
		headers: { Accept: "application/json" },
	});

	if (!response.ok) {
		throw new Error(`Server returned ${response.status}`);
	}

	const data = await response.json();
	return data && typeof data === "object" ? data : {};
}
