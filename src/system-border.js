/**
 * Pure helpers for the RPG Maker 2000/2003 window frame ("border") that is
 * cut out of a system graphic and drawn around the player iframe.
 *
 * No DOM access here, so everything can be tested in Node (tests/).
 *
 * The frame is the 32x32 tile at (32, 0) of the 160x80 system graphic:
 *   - 4 corners of 8x8 pixels
 *   - 4 edges: 16 pixels long, 8 pixels thick (repeated along the window side)
 *   - the middle 16x16 is not part of the frame
 * RPG Maker allocates 8 pixels for the frame on every side, but how many of
 * them are opaque is up to the artist: there can be transparent pixels outside
 * the stroke, inside it, or both, and the amount differs per graphic and side.
 * Tiles are plain `{ width, height, data }` objects with RGBA bytes, like
 * ImageData.
 */

export const BORDER_TILE = Object.freeze({ x: 32, y: 0, size: 32, alloc: 8 });

/**
 * Colours artists commonly use as a "transparent" key. Used as extra evidence
 * when a graphic has no transparent outer corners to give the key away.
 */
export const COMMON_KEY_COLORS = Object.freeze([
	[255, 0, 255], // magenta
	[0, 255, 0], // lime
	[0, 255, 255], // cyan
]);

const OPAQUE = 255;
// Share of a tile side that has to be the key colour next to the window
const INNER_SIDE_SHARE = 0.6;
// Share of the tile's middle the key colour has to have (as its most common colour)
const CENTER_MIN_SHARE = 0.3;
// A real key colour covers a good part of the frame area, but never all of it
const MIN_REMOVED_SHARE = 0.1;
const MAX_REMOVED_SHARE = 0.85;
// Corner keys only cut out a few pixels of the frame, but at least some
const MIN_CORNER_SHARE = 0.001;

const SIDES = ["top", "right", "bottom", "left"];

/** Copy `size` x `size` pixels starting at (x, y) out of an RGBA image. */
export function cropTile(image, x, y, size = BORDER_TILE.size) {
	const data = new Uint8ClampedArray(size * size * 4);
	for (let row = 0; row < size; row++) {
		const from = ((y + row) * image.width + x) * 4;
		data.set(image.data.subarray(from, from + size * 4), row * size * 4);
	}
	return { width: size, height: size, data };
}

function colorAt(tile, x, y) {
	const i = (y * tile.width + x) * 4;
	return [tile.data[i], tile.data[i + 1], tile.data[i + 2]];
}

function sameColor(a, b) {
	return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** Pixels of the 8 pixel wide ring that holds the frame (corners and edges). */
function inFrame(x, y, size, alloc) {
	return Math.min(x, y, size - 1 - x, size - 1 - y) < alloc;
}

/** Frame pixels that touch the unused middle of the tile (the window side). */
function onInnerBoundary(x, y, size, alloc) {
	return inFrame(x, y, size, alloc) && Math.min(x, y, size - 1 - x, size - 1 - y) === alloc - 1
		&& x >= alloc - 1 && x <= size - alloc && y >= alloc - 1 && y <= size - alloc;
}

function onOuterBoundary(x, y, size) {
	return x === 0 || y === 0 || x === size - 1 || y === size - 1;
}

/**
 * Pixels of the inner boundary of each tile side, excluding the corner blocks:
 * these are the ones next to the window contents.
 */
function innerBoundaryBySide(size, alloc) {
	const last = size - alloc; // first pixel row/column after the frame
	const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);
	const middle = range(alloc, size - alloc);
	return {
		top: middle.map((x) => [x, alloc - 1]),
		bottom: middle.map((x) => [x, last]),
		left: middle.map((y) => [alloc - 1, y]),
		right: middle.map((y) => [last, y]),
	};
}

/**
 * Is `color` the background of the middle of the tile (the part inside the
 * frame ring, which holds the cursor arrows)? The arrows can cover half of it,
 * so: the single most common colour there, with a substantial share.
 */
function isBackgroundOfCenter(tile, color, alloc) {
	const size = tile.width;
	const counts = new Map();
	let total = 0;
	for (let y = alloc; y < size - alloc; y++) {
		for (let x = alloc; x < size - alloc; x++) {
			const [r, g, b] = colorAt(tile, x, y);
			const key = (r << 16) | (g << 8) | b;
			counts.set(key, (counts.get(key) || 0) + 1);
			total++;
		}
	}
	if (!total) return false;
	const wanted = (color[0] << 16) | (color[1] << 8) | color[2];
	const mine = counts.get(wanted) || 0;
	return mine / total >= CENTER_MIN_SHARE && [...counts.values()].every((count) => count <= mine);
}

/**
 * True when `color` forms solid bands across the frame: on some side, at least
 * half of the cross-sections from the outside of the tile to the window side
 * are this one colour from end to end. A see-through colour never does that,
 * the stroke is in the way (open corners are fine, they are not on the edges).
 */
function formsSolidBands(tile, color, alloc) {
	const size = tile.width;
	const pixel = {
		top: (along, depth) => [along, depth],
		bottom: (along, depth) => [along, size - 1 - depth],
		left: (along, depth) => [depth, along],
		right: (along, depth) => [size - 1 - depth, along],
	};
	return SIDES.some((side) => {
		let solid = 0;
		let total = 0;
		for (let along = alloc; along < size - alloc; along++) {
			total++;
			let all = true;
			for (let depth = 0; depth < alloc && all; depth++) {
				const [x, y] = pixel[side](along, depth);
				all = sameColor(colorAt(tile, x, y), color);
			}
			if (all) solid++;
		}
		return total > 0 && solid / total >= 0.5;
	});
}

/**
 * Does `color` appear along the outermost pixels of the tile edges? (The corner
 * blocks don't count: rounded frames have see-through pixels there.)
 */
function touchesTileEdges(tile, color, alloc) {
	const size = tile.width;
	for (let i = alloc; i < size - alloc; i++) {
		for (const [x, y] of [[i, 0], [i, size - 1], [0, i], [size - 1, i]]) {
			if (sameColor(colorAt(tile, x, y), color)) return true;
		}
	}
	return false;
}

/** The most common colour among `colors` and how often it occurs. */
function mostCommon(colors) {
	let best = null;
	let bestCount = 0;
	for (const color of colors) {
		const count = colors.filter((other) => sameColor(other, color)).length;
		if (count > bestCount) {
			best = color;
			bestCount = count;
		}
	}
	return { color: best, count: bestCount };
}

/**
 * Some system graphics paint the see-through parts of the frame in a solid
 * colour instead of using real transparency (e.g. a 24 bit export of a
 * paletted graphic whose transparent index is magenta). Detect that and turn
 * those pixels into real transparency, in place.
 *
 * The frame is only touched when it has no real transparency yet (alpha < 255
 * anywhere in the frame ring means the artist did it properly: leave it alone)
 * and one of these two cases fits:
 *
 * 1. Window side key. One colour fills the window side of at least three tile
 *    sides, and one more sign says it really is the key: it is also in the
 *    outer corners of the tile (rounded frames), or it is a common key colour,
 *    or it is the main background of the tile's middle (RPG Maker draws the
 *    cursor arrows there on the transparent colour) and stays off the outer rim
 *    of the tile edges. It covers 10-85% of the frame.
 * 2. Corner key. Only the rounded corners are see-through (the frame is solid
 *    up to the window): a common key colour (magenta, lime, cyan) in at least
 *    three tile corners, covering no more than a few corner pixels (< 10%).
 *
 * In both cases only key coloured pixels connected to the outside of the tile
 * (or, in case 1, to the window side) are removed, and a colour that forms solid
 * bands across the frame edges, from the outside to the window side, is refused:
 * that is a solid part of the frame, not a see-through area. Same coloured pixels enclosed by the
 * stroke (shading, decoration) are legitimate and stay.
 *
 * @param {{width:number,height:number,data:Uint8ClampedArray}} tile
 * @returns {{changed:boolean, removed:number, keyColor:number[]|null, reason:string}}
 */
export function removeFakeTransparency(tile, { alloc = BORDER_TILE.alloc } = {}) {
	const size = tile.width;
	const none = (reason) => ({ changed: false, removed: 0, keyColor: null, reason });

	let frameArea = 0;
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			if (!inFrame(x, y, size, alloc)) continue;
			frameArea++;
			if (tile.data[(y * size + x) * 4 + 3] < OPAQUE) {
				return none("real-transparency");
			}
		}
	}

	/**
	 * Find the pixels of `color` connected to the tile outside (and the window
	 * side when `inner`). 8 directions: dithered strokes only touch their
	 * see-through holes diagonally.
	 */
	const tryKey = (color, { inner, minShare, maxShare }) => {
		const isKey = (x, y) => inFrame(x, y, size, alloc) && sameColor(colorAt(tile, x, y), color);
		const outerSeeds = [];
		const innerSeeds = [];
		for (let y = 0; y < size; y++) {
			for (let x = 0; x < size; x++) {
				if (!isKey(x, y)) continue;
				if (onOuterBoundary(x, y, size)) outerSeeds.push([x, y]);
				else if (inner && onInnerBoundary(x, y, size, alloc)) innerSeeds.push([x, y]);
			}
		}
		const grow = (seeds) => {
			const reached = new Uint8Array(size * size);
			const stack = seeds.slice();
			for (const [x, y] of seeds) reached[y * size + x] = 1;
			while (stack.length) {
				const [x, y] = stack.pop();
				for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
					const nx = x + dx;
					const ny = y + dy;
					if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
					if (reached[ny * size + nx] || !isKey(nx, ny)) continue;
					reached[ny * size + nx] = 1;
					stack.push([nx, ny]);
				}
			}
			return reached;
		};
		const fromOutside = grow(outerSeeds);
		const fromWindow = grow(innerSeeds);
		const mask = new Uint8Array(size * size);
		let count = 0;
		for (let i = 0; i < mask.length; i++) {
			if (fromOutside[i] || fromWindow[i]) {
				mask[i] = 1;
				count++;
			}
		}
		const share = count / frameArea;
		if (share < minShare) return { ok: false, reason: "key-covers-too-little" };
		if (share >= maxShare) return { ok: false, reason: "key-covers-too-much" };
		return { ok: true, mask, count };
	};

	const apply = (found, color, reason) => {
		for (let i = 0; i < found.mask.length; i++) {
			if (found.mask[i]) tile.data[i * 4] = tile.data[i * 4 + 1] = tile.data[i * 4 + 2] = tile.data[i * 4 + 3] = 0;
		}
		return { changed: true, removed: found.count, keyColor: color, reason };
	};

	const corners = [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]].map(([x, y]) => colorAt(tile, x, y));
	const isCommonKey = (color) => COMMON_KEY_COLORS.some((key) => sameColor(key, color));

	// Case 1: what fills the window side of the frame on most sides
	const sides = innerBoundaryBySide(size, alloc);
	const sideColors = SIDES.map((side) => mostCommon(sides[side].map(([x, y]) => colorAt(tile, x, y))));
	const candidate = mostCommon(sideColors.map((entry) => entry.color)).color;
	let reason = "no-candidate";
	if (candidate) {
		const keySides = SIDES.filter((side) => {
			const pixels = sides[side];
			const matching = pixels.filter(([x, y]) => sameColor(colorAt(tile, x, y), candidate)).length;
			return matching / pixels.length >= INNER_SIDE_SHARE;
		});
		const cornerHits = corners.filter((color) => sameColor(color, candidate)).length;
		if (keySides.length < 3) {
			reason = "window-side-not-uniform";
		} else if (cornerHits < 3 && !isCommonKey(candidate)
			&& !(isBackgroundOfCenter(tile, candidate, alloc) && !touchesTileEdges(tile, candidate, alloc))) {
			// The middle of the tile alone is weak evidence: it also fits a solid dark frame.
			// It only counts when the colour stays off the rim of the tile edges (there the stroke is).
			reason = "not-a-key-colour";
		} else if (formsSolidBands(tile, candidate, alloc)) {
			reason = "key-forms-solid-bands";
		} else {
			const found = tryKey(candidate, { inner: true, minShare: MIN_REMOVED_SHARE, maxShare: MAX_REMOVED_SHARE });
			if (found.ok) return apply(found, candidate, "key-colour");
			reason = found.reason;
		}
	}

	// Case 2: a frame that is solid up to the window, only its rounded corners are keyed
	const cornerKey = mostCommon(corners);
	if (cornerKey.count >= 3 && isCommonKey(cornerKey.color)) {
		const found = tryKey(cornerKey.color, { inner: false, minShare: MIN_CORNER_SHARE, maxShare: MIN_REMOVED_SHARE });
		if (found.ok) return apply(found, cornerKey.color, "corner-key");
	}
	return none(reason);
}

/**
 * Measure how much of the 8 pixel allocation is really used on each side.
 *
 * For every side: `outer` transparent pixels at the outside of the tile, then
 * `thickness` pixels holding the stroke (including any gaps inside it), then
 * `inner` transparent pixels towards the window contents.
 * outer + thickness + inner = alloc.
 *
 * `outer` also looks at the corner blocks so that no part of the frame can end
 * up outside the box it is positioned on. Thickness and inner margin come from
 * the edge (the corners have rounded shapes that say nothing about them).
 *
 * @returns {{empty:boolean, sides:Record<string,{outer:number,thickness:number,inner:number}>}}
 */
export function measureBorder(tile, { alloc = BORDER_TILE.alloc } = {}) {
	const size = tile.width;
	const alphaAt = (x, y) => tile.data[(y * size + x) * 4 + 3];
	// depth 0 = outermost pixel of the side, `alloc - 1` = next to the window
	const at = {
		top: (along, depth) => alphaAt(along, depth),
		bottom: (along, depth) => alphaAt(along, size - 1 - depth),
		left: (along, depth) => alphaAt(depth, along),
		right: (along, depth) => alphaAt(size - 1 - depth, along),
	};

	const sides = {};
	let empty = true;
	for (const side of SIDES) {
		let firstAny = alloc; // shallowest opaque depth, corners included
		let lastEdge = -1; // deepest opaque depth on the edge
		for (let depth = 0; depth < alloc; depth++) {
			for (let along = 0; along < size; along++) {
				if (at[side](along, depth) === 0) continue;
				firstAny = Math.min(firstAny, depth);
				if (along >= alloc && along < size - alloc) lastEdge = Math.max(lastEdge, depth);
			}
		}
		if (firstAny === alloc) {
			sides[side] = { outer: alloc, thickness: 0, inner: 0 };
			continue;
		}
		empty = false;
		if (lastEdge < firstAny) lastEdge = firstAny; // frame only exists in the corners
		sides[side] = { outer: firstAny, thickness: lastEdge - firstAny + 1, inner: alloc - 1 - lastEdge };
	}
	return { empty, sides };
}
