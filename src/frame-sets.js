/**
 * Favorite custom frame sets: a sheet and the ordered frames picked on it, saved
 * in this browser so they can be used again with one click (see the "Frame sets"
 * tab of the sprite picker). One list per game. They are kept in the player's
 * account too (see account-sync.js), so they follow the player to other browsers.
 */

import { MAX_ID_LENGTH, isCleanText, withoutControlCharacters } from "./account-sync.js";

const MAX_SETS = 64;
const MAX_FRAMES = 16;
const MAX_NAME = 40;
const MAX_SHEET_NAME = 128;
// A multi-directional set: 4 rows (up, right, down, left, as in a charset sprite) of 3 walk steps
export const DIRECTIONAL_FRAMES = 12;
// The frame a directional set shows as its picture: facing down, standing
export const DIRECTIONAL_PREVIEW = 7;

function validFrames(frames) {
	return Array.isArray(frames) && frames.length > 0 && frames.length <= MAX_FRAMES &&
		frames.every(f => f && Number.isInteger(f.col) && Number.isInteger(f.row) &&
			f.col >= 0 && f.col < 12 && f.row >= 0 && f.row < 8);
}

export function sameFrames(a, b) {
	return a.length === b.length && a.every((f, i) => f.col === b[i].col && f.row === b[i].row);
}

/** Same frames, both directional or both not. */
export function sameSet(a, b) {
	return !!a.directional === !!b.directional && sameFrames(a.frames, b.frames);
}

/** The frame that stands for a set in a list: the first, or facing down for a directional one. */
export function previewFrame(frames, directional) {
	return directional && frames.length === DIRECTIONAL_FRAMES ? frames[DIRECTIONAL_PREVIEW] : frames[0];
}

/** "col,row;col,row" as the engine reads it; "dir:" in front for a directional set. */
export function framesSpec(frames, directional = false) {
	return `${directional ? "dir:" : ""}${frames.map(f => `${f.col},${f.row}`).join(";")}`;
}

/** The usable sets of a saved list (from this browser or from the account), in the form they are kept in. */
function cleanSets(saved) {
	if (!Array.isArray(saved)) return [];
	const ids = new Set();
	const sets = [];
	for (const s of saved) {
		if (sets.length >= MAX_SETS) break;
		if (!s || !isCleanText(s.id, MAX_ID_LENGTH) || ids.has(s.id) ||
			!isCleanText(s.sheet, MAX_SHEET_NAME) || !validFrames(s.frames) ||
			(s.directional === true && s.frames.length !== DIRECTIONAL_FRAMES)) {
			continue;
		}
		ids.add(s.id);
		sets.push({
			id: s.id,
			name: withoutControlCharacters(s.name ?? "").slice(0, MAX_NAME),
			sheet: s.sheet,
			frames: s.frames.map(f => ({ col: f.col, row: f.row })),
			...(s.directional === true ? { directional: true } : {})
		});
	}
	return sets;
}

/**
 * Joins two lists of sets: the sets of the first, then the ones only the second has. A set that
 * both have (the same id, or the same sheet and frames) is the first list's.
 */
export function mergeFrameSets(preferred, other) {
	const sets = cleanSets(preferred);
	const ids = new Set(sets.map(s => s.id));
	for (const set of cleanSets(other)) {
		if (sets.length >= MAX_SETS) break;
		if (ids.has(set.id) || sets.some(s => s.sheet === set.sheet && sameSet(s, set))) continue;
		sets.push(set);
	}
	return sets;
}

export class FrameSetStore {
	#key;
	#sets = [];
	#listeners = new Set();
	#channel = null;

	constructor(gameId) {
		this.#key = `frame-sets:${gameId}`;
		try {
			this.#sets = cleanSets(JSON.parse(localStorage.getItem(this.#key) || "[]"));
		} catch {
			this.#sets = [];
		}
	}

	list() {
		return this.#sets.slice();
	}

	/** Same sheet and frames (and directional or not) as a saved set, if any. */
	find(sheet, frames, directional = false) {
		return this.#sets.find(s => s.sheet === sheet && sameSet(s, { frames, directional })) ?? null;
	}

	/**
	 * Saves a set. The same sheet and frames again only changes the name.
	 * Returns the saved set, or null when it is not usable or the list is full.
	 */
	add({ name, sheet, frames, directional = false }) {
		if (!isCleanText(sheet, MAX_SHEET_NAME) || !validFrames(frames)) return null;
		if (directional && frames.length !== DIRECTIONAL_FRAMES) return null;
		const cleanName = withoutControlCharacters(name ?? "").trim().slice(0, MAX_NAME);
		const existing = this.find(sheet, frames, directional);
		if (existing) {
			if (cleanName) existing.name = cleanName;
			this.#changed();
			return existing;
		}
		if (this.#sets.length >= MAX_SETS) return null;
		const set = {
			id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
			name: cleanName,
			sheet,
			frames: frames.map(f => ({ col: f.col, row: f.row })),
			...(directional ? { directional: true } : {})
		};
		this.#sets.push(set);
		this.#changed();
		return set;
	}

	remove(id) {
		const before = this.#sets.length;
		this.#sets = this.#sets.filter(s => s.id !== id);
		if (this.#sets.length !== before) this.#changed();
	}

	onChange(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** Keeps the sets in the player's account too. `sync` is an AccountSpriteSync. */
	syncWith(sync) {
		this.#channel = sync.list("frame-sets", {
			read: () => this.list(),
			replace: items => this.#replace(items),
			merge: mergeFrameSets
		});
	}

	// The sets the account has, in place of the ones of this browser (not a change to send back)
	#replace(items) {
		this.#sets = cleanSets(items);
		this.#save();
		this.#notify();
	}

	#changed() {
		this.#save();
		this.#channel?.changed();
		this.#notify();
	}

	#save() {
		try {
			localStorage.setItem(this.#key, JSON.stringify(this.#sets));
		} catch {
			// localStorage unavailable: the sets last until the page is reloaded
		}
	}

	#notify() {
		for (const listener of this.#listeners) listener();
	}
}

export const FRAME_SET_LIMITS = { MAX_SETS, MAX_FRAMES, MAX_NAME };
