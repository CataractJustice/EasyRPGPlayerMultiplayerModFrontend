/**
 * Game styled web chat: the chat takes the look of the game's current system
 * graphic (window background, frame and text colours), like the game's own
 * windows. Toggled in the footer menu; the colours follow the system graphic
 * whenever the game changes it (setSystemImageStyles in system-theme.js).
 *
 * systemPalette is pure (RGBA in, colours out) so it can be tested in Node.
 */

import { loadItem, saveItem } from "./storage.js";
import { PLAYER_BASE_WIDTH } from "./config.js";

export const STORAGE_KEY_CHAT_SYSTEM_STYLE = "chat-system-style";

// System graphic layout (RPG Maker 2000/2003, 160x80)
const WINDOW_BACKGROUND = { x: 0, y: 0, size: 32 };
const FRAME = { x: 32, y: 0, size: 32, ring: 8 };
const FONT_COLORS = { x: 0, y: 48, size: 16, perRow: 10 };
// Font colours the chat uses: 0 normal text, 1 terms (names), 2 highlights, 3 disabled
const TEXT = 0, NAME = 1, HIGHLIGHT = 2, DISABLED = 3;

/** Average colour of the opaque pixels in a rectangle, or null when there are none. */
function averageColor(sheet, x0, y0, width, height, keep = () => true) {
	let r = 0, g = 0, b = 0, count = 0;
	for (let y = y0; y < y0 + height; y++) {
		for (let x = x0; x < x0 + width; x++) {
			if (!keep(x - x0, y - y0)) continue;
			const i = (y * sheet.width + x) * 4;
			if (sheet.data[i + 3] < 128) continue;
			r += sheet.data[i];
			g += sheet.data[i + 1];
			b += sheet.data[i + 2];
			count++;
		}
	}
	return count ? [Math.round(r / count), Math.round(g / count), Math.round(b / count)] : null;
}

function fontColor(sheet, index) {
	const x = FONT_COLORS.x + (index % FONT_COLORS.perRow) * FONT_COLORS.size;
	const y = FONT_COLORS.y + Math.floor(index / FONT_COLORS.perRow) * FONT_COLORS.size;
	return averageColor(sheet, x, y, FONT_COLORS.size, FONT_COLORS.size);
}

function luminance([r, g, b]) {
	const lin = (c) => {
		const v = c / 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a, b) {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}


// Readability rules (WCAG contrast ratios), the same for every game. They are
// checked against the lightest part of the window background (its bright
// spots, not its average), with nothing laid over the window:
const TEXT_CONTRAST = 7;      // message text
const COLOR_CONTRAST = 6;     // names, scope colours, times and small buttons
const WHITE = [255, 255, 255], BLACK = [0, 0, 0];

/** Colour of the pixel at a luminance percentile of the opaque pixels in a rectangle. */
function percentileColor(sheet, x0, y0, size, percentile) {
	const pixels = [];
	for (let y = y0; y < y0 + size; y++) {
		for (let x = x0; x < x0 + size; x++) {
			const i = (y * sheet.width + x) * 4;
			if (sheet.data[i + 3] < 128) continue;
			const color = [sheet.data[i], sheet.data[i + 1], sheet.data[i + 2]];
			pixels.push([luminance(color), color]);
		}
	}
	if (!pixels.length) return null;
	pixels.sort((p, q) => p[0] - q[0]);
	return pixels[Math.min(pixels.length - 1, Math.floor(percentile * pixels.length))][1];
}

/** Mix `color` towards `toward` until it reaches `min` contrast on `background`. */
function ensureContrast(color, toward, background, min) {
	for (let t = 0; t <= 1.0001; t += 0.1) {
		const mixed = color.map((c, i) => Math.round(c + (toward[i] - c) * t));
		if (contrast(mixed, background) >= min) return mixed;
	}
	return toward;
}

/**
 * Colours of a system graphic for the chat, with the readability rules applied
 * so every game gives a readable chat, whatever its window looks like:
 *  - The window background is checked where it is lightest (dark text: where
 *    it is darkest), so the bright spots of a pattern count, not its average.
 *  - The text uses the game's text colour when it reaches a contrast of 7
 *    there, else it is pushed towards white or black (whichever reads better
 *    on that window) until it does.
 *  - Names, scope colours and times use the game's colours, pushed towards the
 *    text colour until they reach a contrast of 6.
 *
 * @param {{width:number,height:number,data:Uint8ClampedArray}} sheet RGBA, transparency applied
 * @returns {{background:number[], frame:number[], text:number[], name:number[], highlight:number[], muted:number[], shadow:number[]}|null}
 */
export function systemPalette(sheet) {
	if (!sheet || sheet.width < 160 || sheet.height < 80) {
		return null;
	}
	const bg = WINDOW_BACKGROUND;
	const background = averageColor(sheet, bg.x, bg.y, bg.size, bg.size) ?? BLACK;
	const frame = averageColor(sheet, FRAME.x, FRAME.y, FRAME.size, FRAME.size,
		(x, y) => Math.min(x, y, FRAME.size - 1 - x, FRAME.size - 1 - y) < FRAME.ring) ?? WHITE;

	// Light text has to stand out from the lightest pixels, dark text from the darkest
	const light = percentileColor(sheet, bg.x, bg.y, bg.size, 0.9) ?? background;
	const dark = percentileColor(sheet, bg.x, bg.y, bg.size, 0.1) ?? background;
	const useLight = contrast(WHITE, light) >= contrast(BLACK, dark);
	const worst = useLight ? light : dark;
	const ink = useLight ? WHITE : BLACK;

	const text = ensureContrast(fontColor(sheet, TEXT) ?? ink, ink, worst, TEXT_CONTRAST);
	const color = (index) => ensureContrast(fontColor(sheet, index) ?? text, text, worst, COLOR_CONTRAST);
	return {
		background,
		frame,
		text,
		name: color(NAME),
		highlight: color(HIGHLIGHT),
		muted: color(DISABLED),
		// The letters' shadow goes the other way from the text
		shadow: useLight ? BLACK : WHITE,
	};
}

/**
 * The scrollbar thumb: the middle piece of the frame's left edge, exactly the
 * stroke (`thickness` columns from `outer`) without corners, so the thumb is a
 * strip of the very frame around game and chat, as thick as its stroke.
 *
 * @param {{width:number,data:Uint8ClampedArray}} tile 32x32 frame tile
 * @param {{outer:number, thickness:number}} side the left side from measureBorder
 * @returns {{width:number,height:number,data:Uint8ClampedArray}|null}
 */
export function frameStrip(tile, side) {
	const size = tile.width, corner = size / 4;
	const width = side?.thickness ?? 0, height = size - 2 * corner;
	if (!width) return null;
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++) {
		const from = ((y + corner) * size + side.outer) * 4;
		data.set(tile.data.subarray(from, from + width * 4), y * width * 4);
	}
	return { width, height, data };
}

export function applyScrollThumb(url, strip, root = document.documentElement) {
	root.style.setProperty("--sys-chat-thumb", url ? `url("${url}")` : "none");
	root.style.setProperty("--sys-chat-thumb-width", String(strip?.width ?? 0));
	root.style.setProperty("--sys-chat-thumb-height", String(strip?.height ?? 0));
}

const rgb = (color) => `rgb(${color.join(" ")})`;

/**
 * Publish the palette and the cursor image as CSS variables (see
 * styles/chat-system.css). `cursorUrl` is the selection cursor cut out of the
 * system graphic.
 */
export function applyChatSystemPalette(palette, cursorUrl, root = document.documentElement) {
	if (!palette) {
		root.classList.remove("chat-system-palette");
		return;
	}
	root.style.setProperty("--sys-chat-bg", rgb(palette.background));
	root.style.setProperty("--sys-chat-frame", rgb(palette.frame));
	root.style.setProperty("--sys-chat-text", rgb(palette.text));
	root.style.setProperty("--sys-chat-name", rgb(palette.name));
	root.style.setProperty("--sys-chat-highlight", rgb(palette.highlight));
	root.style.setProperty("--sys-chat-muted", rgb(palette.muted));
	root.style.setProperty("--sys-chat-shadow", palette.shadow.join(" "));
	root.style.setProperty("--sys-chat-cursor", cursorUrl ? `url("${cursorUrl}")` : "none");
	root.classList.add("chat-system-palette");
}

const STRETCH_MODES = ["stretch", "tiled", "none"];

/** How the game draws window backgrounds (0 stretch, 1 tiled, 2 none); unknown values keep the current one. */
export function applyWindowStretch(stretch, root = document.documentElement) {
	const mode = STRETCH_MODES[stretch];
	if (mode) {
		root.dataset.systemStretch = mode;
	}
}

export function loadChatSystemStyle() {
	// On unless turned off
	return loadItem(STORAGE_KEY_CHAT_SYSTEM_STYLE) !== "0";
}

/** Wire the footer menu switch: the class on #game-main turns the style on. */
export function setupChatSystemStyle(toggle, gameMain) {
	const apply = (on) => gameMain?.classList.toggle("chat-system-style", on);
	const on = loadChatSystemStyle();
	apply(on);
	trackFullscreenScale(gameMain);
	if (!toggle) return;
	toggle.checked = on;
	toggle.addEventListener("change", () => {
		saveItem(STORAGE_KEY_CHAT_SYSTEM_STYLE, toggle.checked ? "1" : "0");
		apply(toggle.checked);
	});
}

/**
 * In fullscreen the game grows to fill the screen, past the chosen player
 * scale: the theme (chat background, frame strip, cursor, scrollbar) follows
 * the game's real size there, the game's width over its 320 pixels.
 */
function trackFullscreenScale(gameMain) {
	if (!gameMain) return;
	const update = () => {
		const player = gameMain.querySelector(".player-container");
		if (document.fullscreenElement === gameMain && player && !gameMain.classList.contains("integrated-chat")) {
			const scale = player.getBoundingClientRect().width / PLAYER_BASE_WIDTH;
			gameMain.style.setProperty("--system-border-scale", String(scale));
		} else {
			gameMain.style.removeProperty("--system-border-scale");
		}
	};
	document.addEventListener("fullscreenchange", update);
	window.addEventListener("resize", update);
}
