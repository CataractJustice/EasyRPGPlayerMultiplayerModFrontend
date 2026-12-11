import { loadItem, saveItem } from "./storage.js";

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

/**
 * Player display scale (1x-5x). 1x = 320x240, default 2x = 640x480.
 * The choice is persisted in localStorage.
 */

export const STORAGE_KEY_PLAYER_SCALE = "easyrpg_player_scale";

export const PLAYER_BASE_WIDTH = 320;
export const PLAYER_BASE_HEIGHT = 240;

export const PLAYER_SCALE_MIN = 1;
export const PLAYER_SCALE_MAX = 5;
export const PLAYER_SCALE_DEFAULT = 2;

/* Integrated chat mode keeps the player at a fixed 960px width. */
export const INTEGRATED_CHAT_PLAYER_WIDTH = "960px";

export function normalizePlayerScale(value) {
	const scale = Number.parseInt(String(value), 10);

	if (!Number.isFinite(scale) || scale < PLAYER_SCALE_MIN || scale > PLAYER_SCALE_MAX) {
		return null;
	}

	return scale;
}

export function calculateOptimalPlayerScale() {
	if (typeof window === "undefined") {
		return PLAYER_SCALE_DEFAULT;
	}

	const headerHeight = 56;
	const footerHeight = 72;
	const viewportHeight = window.innerHeight;
	const availableHeight = viewportHeight - headerHeight - footerHeight;

	const baseHeight = PLAYER_BASE_HEIGHT;
	const maxScaleByHeight = Math.floor(availableHeight / baseHeight);

	const viewportWidth = window.innerWidth;
	const chatWidth = 320;
	const availableWidth = viewportWidth - chatWidth;
	const maxScaleByWidth = Math.floor(availableWidth / PLAYER_BASE_WIDTH);

	const optimalScale = Math.min(maxScaleByHeight, maxScaleByWidth);

	return Math.max(PLAYER_SCALE_MIN, Math.min(optimalScale, PLAYER_SCALE_MAX));
}

export function getPlayerScale() {
	const raw = loadItem(STORAGE_KEY_PLAYER_SCALE);
	const scale = raw !== null ? normalizePlayerScale(raw) : null;

	return scale ?? calculateOptimalPlayerScale();
}

export function savePlayerScale(scale) {
	if (!normalizePlayerScale(scale)) {
		return false;
	}

	return saveItem(STORAGE_KEY_PLAYER_SCALE, String(scale));
}

export function playerWidthCss(scale) {
	return `${PLAYER_BASE_WIDTH * scale}px`;
}

export function playerHeightCss(scale) {
	return `${PLAYER_BASE_HEIGHT * scale}px`;
}

export const PLAYER_COUNT_REFRESH_MS = 15_000;

export const MAP_PLAYER_COUNT_REFRESH_MS = 500;

export const PLAYER_LIST_REFRESH_MS = 15_000;

export const SPRITES_PER_PAGE = 16;

export const SCREENSHOTS_PER_PAGE = 9;

export const RECENT_EMOJIS_LIMIT = 16;

/**
 * Social links rendered in the page footer and the mobile menu.
 * Both `url` values are defined here; icons come from /socials-icons/.
 *
 * Override with `window.__SOCIAL_LINKS__` before the modules load.
 */
export const SOCIAL_LINKS = [
	{
		name: "Discord",
		url: "https://discord.gg/GD4Qh5aaU4",
		icon: "discord",
	},
	{
		name: "GitHub",
		url: "https://github.com/CataractJustice/EasyRPGPlayerMultiplayerMod",
		icon: "github",
	},
];

export const SOCIAL_ICONS = {
	discord: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>`,
	github: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>`,
};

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
