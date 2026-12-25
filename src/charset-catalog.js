import { loadXYZ } from "./xyz-loader.js";
import { loadPNG } from "./png-loader.js";
import { fetchCustomCharsets } from "./api-customcharsets.js";

/**
 * The character sheets a player can use: the ones of the game and the custom
 * charsets. Shared by the custom frames editor and the sprite overrides window.
 */

const IMAGE_FILE = /\.(png|bmp|xyz)$/i;

/**
 * @param {Promise<object>} gameIndexPromise - The game's index.json.
 * @returns {Promise<Object<string, {filename: string, source: "game"|"custom"}>>}
 *   Sheet name (as the game loads it) to its file.
 */
export async function loadCharsetCatalog(gameIndexPromise) {
	const catalog = {};

	try {
		const index = await gameIndexPromise;
		// The index lists every file twice (with and without its extension) and holds
		// entries that are not sheets. Only the key without extension is a sheet name
		// the game can load.
		for (const [sheet, filename] of Object.entries(index?.cache?.charset || {})) {
			if (typeof filename === "string" && IMAGE_FILE.test(filename) && !IMAGE_FILE.test(sheet)) {
				catalog[sheet] = { filename, source: "game" };
			}
		}
	} catch (error) {
		console.warn("Could not read the character sheets", error);
	}

	try {
		for (const [sheet, filename] of Object.entries(await fetchCustomCharsets())) {
			if (typeof filename === "string" && !catalog[sheet]) {
				catalog[sheet] = { filename, source: "custom" };
			}
		}
	} catch (error) {
		console.warn("Could not load custom charsets", error);
	}

	return catalog;
}

/** Sheet names compare the way the game finds files: the letters A-Z in any case, nothing else. */
export function foldSheetName(name) {
	return String(name).replace(/[A-Z]/g, letter => letter.toLowerCase());
}

const foldedKeys = new WeakMap();

/**
 * Finds a sheet by name. The game's file index is all lowercase ("hero_a004"),
 * but the game itself names sheets as its author wrote them ("Hero_A004"), so
 * names are matched without regard to case, like the game does with its files.
 *
 * @returns {{sheet: string, filename: string, source: "game"|"custom"}|null}
 *   `sheet` is the name as the catalog has it.
 */
export function findSheet(catalog, name) {
	if (typeof name !== "string" || name === "") return null;
	let key = Object.hasOwn(catalog, name) ? name : null;
	if (key === null) {
		let byFolded = foldedKeys.get(catalog);
		if (!byFolded) {
			byFolded = new Map();
			for (const sheet of Object.keys(catalog)) {
				const folded = foldSheetName(sheet);
				if (!byFolded.has(folded)) byFolded.set(folded, sheet);
			}
			foldedKeys.set(catalog, byFolded);
		}
		key = byFolded.get(foldSheetName(name)) ?? null;
	}
	return key === null ? null : { sheet: key, ...catalog[key] };
}

export function charsetUrl(gameId, filename) {
	return `/games/${encodeURIComponent(gameId)}/CharSet/${encodeURIComponent(filename)}`;
}

export const MIN_CHARSET_WIDTH = 288;
export const MIN_CHARSET_HEIGHT = 256;

/**
 * Whether a charset sheet name, filename, or URL starts with "$".
 * Dollar-prefixed sheets use special sizing and must not be padded.
 */
export function isDollarCharset(nameOrUrl) {
	const path = String(nameOrUrl ?? "").split(/[?#]/)[0];
	const segment = path.split("/").pop() ?? "";
	let decoded = segment;
	try {
		decoded = decodeURIComponent(segment);
	} catch {
		// Keep raw segment if percent-encoding is malformed.
	}
	return decoded.startsWith("$");
}

/**
 * Pads a charset image with transparent space up to 288x256 when either
 * dimension is smaller, unless the sheet starts with "$".
 */
export function padCharsetSheet(source, nameOrUrl = "") {
	if (!source || isDollarCharset(nameOrUrl)) {
		return source;
	}
	const width = source.width;
	const height = source.height;
	if (!width || !height || (width >= MIN_CHARSET_WIDTH && height >= MIN_CHARSET_HEIGHT)) {
		return source;
	}
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(width, MIN_CHARSET_WIDTH);
	canvas.height = Math.max(height, MIN_CHARSET_HEIGHT);
	const ctx = canvas.getContext("2d");
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	ctx.drawImage(source, 0, 0);
	return canvas;
}

/**
 * Loads a charset image from a URL and pads non-"$" sheets smaller than 288x256.
 */
export async function loadCharsetImageUrl(url) {
	const lower = String(url).split(/[?#]/)[0].toLowerCase();
	let source;
	if (lower.endsWith(".xyz")) {
		source = await loadXYZ(url);
	} else if (lower.endsWith(".png")) {
		source = await loadPNG(url);
	} else {
		source = await new Promise((resolve, reject) => {
			const image = new Image();
			image.onload = () => resolve(image);
			image.onerror = reject;
			image.src = url;
		});
	}
	return padCharsetSheet(source, url);
}

const images = new Map();

/**
 * Loads the image of a sheet. Resolves with something drawImage accepts.
 * The image is kept for the next time unless `cache` is false, which is for
 * looking through many sheets (a sheet already kept is still used).
 */
export function loadCharsetImage(gameId, filename, { cache = true } = {}) {
	const key = `${gameId}/${filename}`;
	let promise = images.get(key);
	if (!promise) {
		promise = loadCharsetImageUrl(charsetUrl(gameId, filename));
		if (cache) {
			// A failed load can be tried again later
			promise.catch(() => images.delete(key));
			images.set(key, promise);
		}
	}
	return promise;
}

/**
 * How a sheet is laid out: 8 sprites, 4 across and 2 down. A sprite is 3 frames
 * wide (the steps of walking) and 4 tall (facing up, right, down, left).
 * Null if the image does not follow that grid.
 */
export function sheetGrid(image) {
	const frameWidth = image.width / 12;
	const frameHeight = image.height / 8;
	if (!Number.isInteger(frameWidth) || !Number.isInteger(frameHeight) || frameWidth < 1 || frameHeight < 1) {
		return null;
	}
	return { frameWidth, frameHeight, spriteWidth: frameWidth * 3, spriteHeight: frameHeight * 4 };
}

// Row of a sprite that faces the viewer (the rows are up, right, down, left) and its standing column
const FACING_DOWN = 2;
const STANDING = 1;

function prepare(canvas, width, height) {
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	ctx.imageSmoothingEnabled = false;
	ctx.clearRect(0, 0, width, height);
	return ctx;
}

/**
 * Draws one frame (standing, facing the viewer) of one of the 8 sprites of a
 * sheet, scaled to fit the box. Returns false if the sheet does not follow the grid.
 */
export function drawSpriteThumb(canvas, image, spriteIndex, box) {
	const grid = sheetGrid(image);
	if (!grid || spriteIndex < 0 || spriteIndex > 7) return false;
	const { frameWidth, frameHeight } = grid;
	const scale = Math.max(1, Math.floor(Math.min(box.width / frameWidth, box.height / frameHeight)));
	const ctx = prepare(canvas, frameWidth * scale, frameHeight * scale);
	const sx = ((spriteIndex % 4) * 3 + STANDING) * frameWidth;
	const sy = (Math.floor(spriteIndex / 4) * 4 + FACING_DOWN) * frameHeight;
	ctx.drawImage(image, sx, sy, frameWidth, frameHeight, 0, 0, canvas.width, canvas.height);
	return true;
}

/**
 * Draws one frame (a cell of the sheet's 12 x 8 grid, {col, row}) scaled to fit the box,
 * as custom frames show it. Returns false if the sheet does not follow the grid.
 */
export function drawFrameThumb(canvas, image, frame, box) {
	const grid = sheetGrid(image);
	if (!grid || !frame || frame.col < 0 || frame.col > 11 || frame.row < 0 || frame.row > 7) return false;
	const { frameWidth, frameHeight } = grid;
	const scale = Math.max(1, Math.floor(Math.min(box.width / frameWidth, box.height / frameHeight)));
	const ctx = prepare(canvas, frameWidth * scale, frameHeight * scale);
	ctx.drawImage(image, frame.col * frameWidth, frame.row * frameHeight, frameWidth, frameHeight, 0, 0, canvas.width, canvas.height);
	return true;
}

/**
 * Draws one whole sprite (all 12 frames) at its own size, as it is in the sheet.
 * Returns false if the sheet does not follow the grid.
 */
export function drawSpriteBlock(canvas, image, spriteIndex) {
	const grid = sheetGrid(image);
	if (!grid || spriteIndex < 0 || spriteIndex > 7) return false;
	const { spriteWidth, spriteHeight } = grid;
	const ctx = prepare(canvas, spriteWidth, spriteHeight);
	ctx.drawImage(
		image,
		(spriteIndex % 4) * spriteWidth, Math.floor(spriteIndex / 4) * spriteHeight, spriteWidth, spriteHeight,
		0, 0, spriteWidth, spriteHeight
	);
	return true;
}

/**
 * Draws a sheet at its own size, or as 8 small pictures, one per sprite (4 across,
 * 2 down, each standing and facing the viewer) when `compact` is set.
 */
export function drawSheetOverview(canvas, image, compact) {
	const grid = compact ? sheetGrid(image) : null;
	if (!grid) {
		prepare(canvas, image.width, image.height).drawImage(image, 0, 0);
		return;
	}
	const { frameWidth, frameHeight } = grid;
	const ctx = prepare(canvas, frameWidth * 4, frameHeight * 2);
	for (let index = 0; index < 8; index++) {
		ctx.drawImage(
			image,
			((index % 4) * 3 + STANDING) * frameWidth, (Math.floor(index / 4) * 4 + FACING_DOWN) * frameHeight,
			frameWidth, frameHeight,
			(index % 4) * frameWidth, Math.floor(index / 4) * frameHeight, frameWidth, frameHeight
		);
	}
}
