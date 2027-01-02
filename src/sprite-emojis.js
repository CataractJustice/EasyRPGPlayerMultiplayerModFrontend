import { findSheet, foldSheetName, loadCharsetImage, sheetGrid } from "./charset-catalog.js";

/**
 * Sprites as chat emojis: `:#{sheet}{index}:` (the index is the last digit, 0-7) shows that
 * sprite standing and facing the viewer, the way `:name:` shows an emoji. Typing `:#` in the
 * chat searches the game's sprites instead of the emojis. Clicking one in the chat opens the
 * sprite picker searching its sheet.
 *
 * The picture is made here from the sheet (a data: URL), so it is an <img> like any emoji and
 * the chat input keeps it the same way (see chat-input.js).
 */

export const SPRITE_EMOJI_MARK = "#";
// Shown until the sheet is loaded
export const SPRITE_EMOJI_PENDING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const MAX_SHEET_NAME = 128;
const SEARCH_SHEETS = 8;

// Row of a sprite that faces the viewer (the rows are up, right, down, left) and its standing column
const FACING_DOWN = 2;
const STANDING = 1;

let source = null;
let catalogPromise = null;
// "sheet\nindex" -> Promise<string|null> (the picture, null when there is none)
const pictures = new Map();
// The pictures already made, for drawing without waiting
const ready = new Map();

/**
 * @param {Object} options
 * @param {() => string} options.gameId
 * @param {() => Promise<object>} options.catalog - The sheets (loadCharsetCatalog)
 * @param {() => Promise<Array<{sheet: string, index: number}>>} [options.favorites]
 * @param {(sheet: string) => void} [options.openPicker] - Opens the sprite picker searching a sheet
 */
export function setSpriteEmojiSource(options) {
	source = options;
	catalogPromise = null;
	pictures.clear();
	ready.clear();
}

/** {sheet, index} of a sprite emoji name ("#" + sheet + index), or null. */
export function parseSpriteEmojiName(name) {
	if (typeof name !== "string" || !name.startsWith(SPRITE_EMOJI_MARK)) return null;
	const match = name.slice(SPRITE_EMOJI_MARK.length).match(/^([^:\r\n]+)([0-7])$/);
	if (!match || match[1].length > MAX_SHEET_NAME) return null;
	return { sheet: match[1], index: Number(match[2]) };
}

export function spriteEmojiName(sheet, index) {
	return `${SPRITE_EMOJI_MARK}${sheet}${index}`;
}

function catalog() {
	if (!source?.catalog) return Promise.resolve({});
	catalogPromise ??= Promise.resolve(source.catalog()).catch(() => {
		catalogPromise = null;
		return {};
	});
	return catalogPromise;
}

function makePicture(image, index) {
	const grid = sheetGrid(image);
	if (!grid) return null;
	const { frameWidth, frameHeight } = grid;
	const canvas = document.createElement("canvas");
	canvas.width = frameWidth;
	canvas.height = frameHeight;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(image,
		((index % 4) * 3 + STANDING) * frameWidth, (Math.floor(index / 4) * 4 + FACING_DOWN) * frameHeight,
		frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
	// Only the character, without the empty space around it, so it fills the emoji's box like
	// an emoji does. An empty space of the sheet is no sprite.
	const pixels = ctx.getImageData(0, 0, frameWidth, frameHeight).data;
	let left = frameWidth, top = frameHeight, right = -1, bottom = -1;
	for (let y = 0; y < frameHeight; y++) {
		for (let x = 0; x < frameWidth; x++) {
			if (pixels[(y * frameWidth + x) * 4 + 3] !== 0) {
				if (x < left) left = x;
				if (x > right) right = x;
				if (y < top) top = y;
				if (y > bottom) bottom = y;
			}
		}
	}
	if (right < 0) return null;
	const width = right - left + 1;
	const height = bottom - top + 1;
	if (width === frameWidth && height === frameHeight) return canvas.toDataURL("image/png");
	const cropped = document.createElement("canvas");
	cropped.width = width;
	cropped.height = height;
	cropped.getContext("2d").drawImage(canvas, left, top, width, height, 0, 0, width, height);
	return cropped.toDataURL("image/png");
}

/**
 * The picture of a sprite (standing, facing the viewer) as a data: URL, or null when the
 * sheet is not one of the game's, or that sprite is empty.
 */
export function loadSpriteEmoji(sheet, index) {
	const key = `${foldSheetName(sheet)}\n${index}`;
	let promise = pictures.get(key);
	if (!promise) {
		promise = (async () => {
			const entry = findSheet(await catalog(), sheet);
			if (!entry || !source) return null;
			const image = await loadCharsetImage(source.gameId(), entry.filename);
			const url = makePicture(image, index);
			if (url) ready.set(key, url);
			return url;
		})().catch(() => {
			// Could not load it now: tried again next time
			pictures.delete(key);
			return null;
		});
		pictures.set(key, promise);
	}
	return promise;
}

/** The picture if it was made already, else null. */
export function spriteEmojiUrlNow(sheet, index) {
	return ready.get(`${foldSheetName(sheet)}\n${index}`) ?? null;
}

/**
 * Sprites for the `:#query` suggestions: {name, url, sheet, index}. With nothing typed after
 * the "#", the player's favorite sprites. Else the sprite named exactly (sheet + index) first,
 * then the sprites of the sheets whose names start with the text, then of the ones that have
 * it anywhere. Empty sprites are left out.
 */
export async function searchSpriteEmojis(query, limit = 24) {
	const text = String(query ?? "");
	let candidates = [];
	if (text === "") {
		const favorites = await Promise.resolve(source?.favorites?.()).catch(() => null);
		candidates = Array.isArray(favorites) ? favorites.slice(0, limit * 2) : [];
	} else {
		const sheetsByName = await catalog();
		const sheets = Object.keys(sheetsByName);
		const needle = foldSheetName(text);
		const exact = parseSpriteEmojiName(SPRITE_EMOJI_MARK + text);
		const exactEntry = exact && findSheet(sheetsByName, exact.sheet);
		if (exactEntry) candidates.push({ sheet: exactEntry.sheet, index: exact.index });
		const starts = [];
		const contains = [];
		for (const sheet of sheets) {
			const folded = foldSheetName(sheet);
			if (folded.startsWith(needle)) starts.push(sheet);
			else if (folded.includes(needle)) contains.push(sheet);
		}
		const byName = (a, b) => a.localeCompare(b);
		for (const sheet of [...starts.sort(byName), ...contains.sort(byName)].slice(0, SEARCH_SHEETS)) {
			for (let index = 0; index < 8; index++) {
				if (!candidates.some(c => c.sheet === sheet && c.index === index)) candidates.push({ sheet, index });
			}
		}
	}
	const pictured = await Promise.all(candidates.map(async c => ({ ...c, url: await loadSpriteEmoji(c.sheet, c.index) })));
	return pictured
		.filter(c => c.url)
		.slice(0, limit)
		.map(c => ({ name: spriteEmojiName(c.sheet, c.index), url: c.url, sheet: c.sheet, index: c.index }));
}

// Pixel perfect: the box the CSS gives an emoji (2.15em, 6em for a lone one, 20px in the input)
// would stretch a sprite by any amount (3.1 times), which draws some of its pixels wider than
// others. A sprite is drawn instead at a whole number of screen pixels per pixel of the sprite,
// the largest that fits that box, counted in the screen's pixels (devicePixelRatio: 1.25, 2, 3,
// and browser zoom), so it stays sharp at any scale of the page.
const SPRITE_IMAGES = "img.chat-sprite-emoji, img[data-emoji^='#']";

export function fitSpriteEmoji(img) {
	if (!img.naturalWidth || !img.naturalHeight || img.src === SPRITE_EMOJI_PENDING) return;
	if (!img.isConnected) {
		// Not on the page yet (still being put together): measured once it is
		requestAnimationFrame(() => {
			if (img.isConnected) fitSpriteEmoji(img);
		});
		return;
	}
	// The box the CSS gives it
	img.style.width = "";
	img.style.height = "";
	const style = getComputedStyle(img);
	const boxWidth = parseFloat(style.width);
	const boxHeight = parseFloat(style.height);
	if (!(boxWidth > 0) || !(boxHeight > 0)) return;
	const ratio = window.devicePixelRatio || 1;
	const scale = Math.floor(Math.min(boxWidth * ratio / img.naturalWidth, boxHeight * ratio / img.naturalHeight));
	// Smaller than the sprite itself (the 20px input): left to the CSS
	if (scale < 1) return;
	img.style.width = `${img.naturalWidth * scale / ratio}px`;
	img.style.height = `${img.naturalHeight * scale / ratio}px`;
}

export function fitSpriteEmojisIn(root) {
	for (const img of root.querySelectorAll(SPRITE_IMAGES)) fitSpriteEmoji(img);
}

// Every sprite picture, wherever it is (messages, the input, the suggestions), when it loads
document.addEventListener("load", (event) => {
	const img = event.target;
	if (img instanceof HTMLImageElement && img.matches(SPRITE_IMAGES)) fitSpriteEmoji(img);
}, true);

// The screen's scale changed (browser zoom, moved to another screen): all of them again
let fittedRatio = window.devicePixelRatio || 1;
function refitIfScaleChanged() {
	const ratio = window.devicePixelRatio || 1;
	if (ratio === fittedRatio) return;
	fittedRatio = ratio;
	fitSpriteEmojisIn(document);
}
function watchPixelRatio() {
	matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener("change", () => {
		refitIfScaleChanged();
		watchPixelRatio();
	}, { once: true });
}
watchPixelRatio();
window.addEventListener("resize", refitIfScaleChanged);

/** Opens the sprite picker searching a sheet. */
export function openSpritePickerAt(sheet) {
	source?.openPicker?.(sheet);
}
