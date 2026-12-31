import { loadXYZ } from "./xyz-loader.js";
import { readPalettedPNG } from "./png-palette.js";
import { readPalettedBMP } from "./bmp-palette.js";
import { BORDER_TILE, cropTile, removeFakeTransparency, measureBorder } from "./system-border.js";
import { systemPalette, applyChatSystemPalette, applyWindowStretch, frameStrip, applyScrollThumb } from "./chat-system-style.js";

const BORDER_MODES = ["outside", "overlay", "off"];


/**
 * How the border is drawn around the player iframe:
 *  - "outside": around the iframe, in space of its own. Never covers the game.
 *  - "overlay": on top of the iframe, covering only the opaque pixels of the
 *    frame (the transparent parts let the game show through).
 *  - "off":     no border.
 * `?system-border=` in the page URL wins over the `data-system-border`
 * attribute of the wrapper element.
 */
export function getSystemBorderMode(wrapper) {
	const fromUrl = new URLSearchParams(window.location.search).get("system-border");
	if (BORDER_MODES.includes(fromUrl)) {
		return fromUrl;
	}
	const fromPage = wrapper?.dataset.systemBorder;
	return BORDER_MODES.includes(fromPage) ? fromPage : "outside";
}

function toCanvas(image) {
	const canvas = document.createElement("canvas");
	canvas.width = image.width;
	canvas.height = image.height;
	canvas.getContext("2d").putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
	return canvas;
}

/**
 * Cut the window frame out of a decoded system graphic (RGBA, transparency
 * already applied the RPG Maker way), repair fake transparency and measure how
 * much of the 8 pixel allocation is really used.
 *
 * @param {{width:number,height:number,data:Uint8ClampedArray}} sheet
 * @returns {{url:string, empty:boolean, sides:object, fake:object}}
 */
export function buildSystemBorder(sheet) {
	if (sheet.width < BORDER_TILE.x + BORDER_TILE.size || sheet.height < BORDER_TILE.size) {
		// Not a system graphic sheet: no frame in it
		const sides = Object.fromEntries(["top", "right", "bottom", "left"].map((side) => [side, { outer: BORDER_TILE.alloc, thickness: 0, inner: 0 }]));
		return { url: "", empty: true, sides, fake: { changed: false, removed: 0, keyColor: null, reason: "sheet-too-small" } };
	}
	const tile = cropTile(sheet, BORDER_TILE.x, BORDER_TILE.y, BORDER_TILE.size);
	const fake = removeFakeTransparency(tile);
	const { empty, sides } = measureBorder(tile);
	return { url: toCanvas(tile).toDataURL("image/png"), tile, empty, sides, fake };
}

/**
 * Publish a built border as CSS variables and switch the wrapper on.
 *
 * Variables (all in system graphic pixels, scaled by --system-border-scale):
 *   --sb-<side>      pixels of the allocation that are really used (the width of
 *                    the border: layout space in "outside" mode)
 *   --sb-out-<side>  transparent pixels outside the stroke. The image is drawn
 *                    this far outside the box (border-image-outset) so that the
 *                    stroke starts exactly at the edge of the box.
 */
export function applySystemBorder(border, wrapper = document.getElementById("player-wrapper")) {
	const root = document.documentElement;
	root.style.setProperty("--system-border-image", `url("${border.url}") ${BORDER_TILE.alloc} repeat`);
	root.style.setProperty("--system-border-source", `url("${border.url}")`);
	root.style.setProperty("--system-border-slice", String(BORDER_TILE.alloc));
	for (const [side, measured] of Object.entries(border.sides)) {
		root.style.setProperty(`--sb-${side}`, String(measured.thickness));
		root.style.setProperty(`--sb-out-${side}`, String(measured.outer === BORDER_TILE.alloc ? 0 : measured.outer));
	}

	if (!wrapper) {
		return;
	}
	const mode = getSystemBorderMode(wrapper);
	wrapper.dataset.systemBorder = mode;
	// Nothing opaque in the frame (e.g. a fully transparent graphic): no border
	wrapper.classList.toggle("system-border-ready", mode !== "off" && !border.empty);
}

/**
 * Load a system graphic file (.xyz or .png).
 *
 * @param {string} url
 * @returns {Promise<{img: HTMLImageElement, sheet: {width:number,height:number,data:Uint8ClampedArray}}|null>}
 *   `img` is the graphic as the browser shows it, `sheet` its pixels with RPG
 *   Maker's transparency applied (palette index 0 is see-through). Null for a
 *   file type that is not a system graphic.
 */
export async function loadSystemSheet(url) {
	let imageUrl;
	// The system graphic with RPG Maker's transparency applied (palette index 0)
	let sheet = null;
	const extension = url.toLowerCase().split(".").pop();
	if (extension === "xyz") {
		const canvas = await loadXYZ(url);
		imageUrl = canvas.toDataURL("image/png");
		const { width, height } = canvas;
		sheet = { width, height, data: canvas.getContext("2d").getImageData(0, 0, width, height).data };
	} else if (extension === "png") {
		imageUrl = url;
		try {
			const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
			sheet = await readPalettedPNG(bytes);
		} catch (error) {
			console.warn("Could not read system graphic palette, using the browser image", error);
		}
	} else if (extension === "bmp") {
		imageUrl = url;
		try {
			sheet = readPalettedBMP(new Uint8Array(await (await fetch(url)).arrayBuffer()));
		} catch (error) {
			console.warn("Could not read system graphic palette, using the browser image", error);
		}
	} else {
		return null;
	}

	const img = new Image();
	img.crossOrigin = "anonymous";

	await new Promise((resolve, reject) => {
		img.onload = resolve;
		img.onerror = reject;
		img.src = imageUrl;
	});

	if (!sheet) {
		// 24/32 bit PNG: whatever the browser decodes (real alpha, or solid fake colours)
		const canvas = document.createElement("canvas");
		canvas.width = img.naturalWidth;
		canvas.height = img.naturalHeight;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		ctx.drawImage(img, 0, 0);
		sheet = { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
	}
	return { img, sheet };
}

/**
 * File name of a system graphic in the game's index.json. The index keys are
 * lower case, with and without extension; the game gives the name as written
 * in its database (any case, sometimes with an extension).
 */
export function findSystemFile(systemCache, systemName) {
	if (!systemCache || !systemName) return null;
	const key = systemName.toLowerCase();
	return systemCache[systemName] ?? systemCache[key] ?? systemCache[key.replace(/\.[^.]*$/, "")] ?? null;
}

let latestRequest = 0;

/**
 * Load the system theme images for a game and apply them as CSS variables.
 *
 * @param {string} gameId
 * @param {string} systemName
 * @param {number} [stretch] how the game draws window backgrounds (0 stretch,
 *   1 tiled, 2 none), given by the game. Unknown before the game runs.
 */
export async function setSystemImageStyles(gameId, systemName, stretch) {
	// The page's first guess (no stretch, before the game runs) never replaces a
	// theme the game asked for
	if (stretch === undefined && latestRequest) return;
	// Themes can change faster than their images load: only the latest applies
	const request = ++latestRequest;
	applyWindowStretch(stretch);
	try {
		const basePath = `/games/${encodeURIComponent(gameId)}`;
		const response = await fetch(`${basePath}/index.json`);
		const index = await response.json();
		const filename = findSystemFile(index.cache.system, systemName);
		if (!filename) {
			console.warn("System graphic not in the game index", systemName);
			return;
		}
		const url = `${basePath}/System/${encodeURIComponent(filename)}`;

		const loaded = await loadSystemSheet(url);
		if (!loaded || request !== latestRequest) {
			return;
		}
		const { img, sheet } = loaded;

		function crop(x, y, width, height) {
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;

			const ctx = canvas.getContext("2d");
			ctx.drawImage(img, x, y, width, height, 0, 0, width, height);

			return canvas.toDataURL("image/png");
		}

		const background = crop(0, 0, 32, 32);
		const textBackground = crop(0, 48, 16, 16);

		const root = document.documentElement;
		root.style.setProperty("--system-background-image", `url("${background}")`);
		root.style.setProperty("--system-text-background-image", `url("${textBackground}")`);

		// The frame around the player iframe
		const border = buildSystemBorder(sheet);
		applySystemBorder(border);
		const strip = border.tile && !border.empty ? frameStrip(border.tile, border.sides.left) : null;
		applyScrollThumb(strip && toCanvas(strip).toDataURL("image/png"), strip);

		// Colours and selection cursor of the game styled chat. The cursor comes from
		// the sheet, which has the game's transparency applied (its middle is see-through)
		applyChatSystemPalette(systemPalette(sheet), toCanvas(cropTile(sheet, 64, 0, 32)).toDataURL("image/png"));
	} catch (error) {
		console.warn("Could not apply system theme images", error);
	}
}
