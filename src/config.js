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
 * Whether profile pictures are shown next to chat messages.
 * Off by default; persisted so the choice survives a reload.
 */
export const STORAGE_KEY_CHAT_PFP = "easyrpg_chat_show_pfp";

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

	// The first time (nothing saved yet) the player always starts at 2x
	return scale ?? PLAYER_SCALE_DEFAULT;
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

export const PLAYER_LIST_REFRESH_MS = 5_000;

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
		url: "https://github.com/MeQ21/",
		icon: "github",
	},
];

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
