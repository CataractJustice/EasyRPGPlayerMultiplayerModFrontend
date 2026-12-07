/**
 * Centralized application configuration.
 *
 * Override any runtime value by setting the corresponding global
 * `window.__<NAME>__` before the modules load.
 */

export const STORAGE_KEY_GUEST_USERNAME = "easyrpg_guest_username";
export const STORAGE_KEY_GUEST_UUID = "easyrpg_guest_uuid";
export const STORAGE_KEY_ACCOUNT_ID = "easyrpg_account_id";
export const STORAGE_KEY_ACCOUNT_TYPE = "easyrpg_account_type";
export const STORAGE_KEY_AUTH_TOKEN = "easyrpg_auth_token";
export const STORAGE_KEY_RECENT_EMOJIS = "easyrpg_recent_emojis";

export const PLAYER_COUNT_REFRESH_MS = 15_000;

export const MAP_PLAYER_COUNT_REFRESH_MS = 500;

export const PLAYER_LIST_REFRESH_MS = 15_000;

export const SPRITES_PER_PAGE = 16;

export const SCREENSHOTS_PER_PAGE = 9;

export const RECENT_EMOJIS_LIMIT = 16;

/**
 * Return the WebSocket URL used by the EasyRPG multiplayer client.
 *
 * Override priority:
 *  1. window.__SERVER_URL__
 *  2. The data-ws-path attribute on the <html> element
 *  3. The current page origin, switching the protocol to ws:// / wss://.
 *
 * @returns {string}
 */
export function getServerUrl() {
	if (typeof window !== "undefined" && window.__SERVER_URL__) {
		return window.__SERVER_URL__;
	}

	if (typeof window === "undefined") {
		return "ws://localhost:4040";
	}

	const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
	const host = window.location.host;
	const wsPath = document.documentElement.dataset.wsPath;

	if (wsPath && wsPath !== "/") {
		return `${protocol}//${host}/${wsPath.replace(/^\/+/, "")}`;
	}

	return `${protocol}//${host}`;
}

/**
 * Return the REST API base URL used by the game picker and other UI features.
 *
 * Override priority:
 *  1. window.__API_BASE_URL__
 *  2. The current page origin (http:// or https:// + host).
 *
 * @returns {string}
 */
export function getApiBaseUrl() {
	if (typeof window !== "undefined" && window.__API_BASE_URL__) {
		return window.__API_BASE_URL__;
	}

	if (typeof window === "undefined") {
		return "http://localhost:4040";
	}

	return `${window.location.protocol}//${window.location.host}`;
}
