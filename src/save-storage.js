import { SAVE_SLOTS, saveFileName } from "./save-title.js";

/**
 * The game's save files. The engine keeps them in IndexedDB (Emscripten's IDBFS, one
 * database per game named like the Save folder) and copies them into its own memory when
 * it starts. After every save in the game it writes its memory back to IndexedDB, which
 * also removes files that are not in its memory.
 *
 * So a change made here goes to IndexedDB, and also into the memory of the running game
 * (if it is running): otherwise the game's next save would undo it.
 */

const STORE = "FILE_DATA";
// Emscripten's IDBFS: same version and layout, so the game can open what is made here
const DB_VERSION = 21;
// A regular file that anyone may read and write (0o100666), like the files the game writes
const FILE_MODE = 33206;

const saveFolder = (gameId) => `/easyrpg/${gameId}/Save`;
const savePath = (gameId, slot) => `${saveFolder(gameId)}/${saveFileName(slot)}`;

function openDatabase(gameId) {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(saveFolder(gameId), DB_VERSION);
		request.onupgradeneeded = () => {
			// The game has never been played here: make the database the way the game does
			const db = request.result;
			const store = db.objectStoreNames.contains(STORE) ? request.transaction.objectStore(STORE) : db.createObjectStore(STORE);
			if (!store.indexNames.contains("timestamp")) store.createIndex("timestamp", "timestamp", { unique: false });
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
		request.onblocked = () => reject(new Error("The save database is busy"));
	});
}

async function withStore(gameId, mode, work) {
	const db = await openDatabase(gameId);
	try {
		return await new Promise((resolve, reject) => {
			const transaction = db.transaction([STORE], mode);
			const result = work(transaction.objectStore(STORE));
			transaction.oncomplete = () => resolve(result);
			transaction.onerror = () => reject(transaction.error);
			transaction.onabort = () => reject(transaction.error ?? new Error("Aborted"));
		});
	} finally {
		db.close();
	}
}

/**
 * Every slot of the file screen, with its file if it has one.
 *
 * @param {string} gameId
 * @returns {Promise<{slot: number, contents: Uint8Array|null, modified: Date|null}[]>}
 */
export async function listSaves(gameId) {
	const records = await withStore(gameId, "readonly", (store) => {
		const found = [];
		for (let slot = 1; slot <= SAVE_SLOTS; slot++) {
			const request = store.get(savePath(gameId, slot));
			request.onsuccess = () => { found[slot - 1] = request.result ?? null; };
		}
		return found;
	});
	return records.map((record, index) => ({
		slot: index + 1,
		contents: record?.contents ? new Uint8Array(record.contents) : null,
		modified: record?.timestamp ? new Date(record.timestamp) : null,
	}));
}

/**
 * Puts a change into the memory of the running game. False when the game is not running
 * (it reads IndexedDB when it starts, so it gets the change then).
 */
function mirrorToGame(fs, gameId, slot, contents) {
	if (!fs) return false;
	try {
		if (!fs.analyzePath(saveFolder(gameId)).exists) return false;
		const path = savePath(gameId, slot);
		if (contents) fs.writeFile(path, contents);
		else if (fs.analyzePath(path).exists) fs.unlink(path);
		return true;
	} catch (error) {
		console.warn("Could not update the save in the running game", error);
		return false;
	}
}

/**
 * Writes a save file into a slot.
 *
 * @param {string} gameId
 * @param {number} slot - 1 to SAVE_SLOTS
 * @param {Uint8Array} contents
 * @param {object|null} fs - The Emscripten FS of the running game, if any
 * @returns {Promise<boolean>} Whether the running game got it too
 */
export async function writeSave(gameId, slot, contents, fs) {
	await withStore(gameId, "readwrite", (store) => {
		store.put({ timestamp: new Date(), mode: FILE_MODE, contents }, savePath(gameId, slot));
	});
	return mirrorToGame(fs, gameId, slot, contents);
}

/**
 * Deletes the save file of a slot.
 *
 * @returns {Promise<boolean>} Whether the running game got it too
 */
export async function deleteSave(gameId, slot, fs) {
	await withStore(gameId, "readwrite", (store) => {
		store.delete(savePath(gameId, slot));
	});
	return mirrorToGame(fs, gameId, slot, null);
}

/** Gives the browser a save file to download, named after the game, the slot and its time. */
export function downloadSave(gameId, slot, contents, modified) {
	const date = modified ?? new Date();
	const pad = (value) => String(value).padStart(2, "0");
	const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}h${pad(date.getMinutes())}m${pad(date.getSeconds())}s`;
	const url = URL.createObjectURL(new Blob([contents], { type: "application/octet-stream" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = `${gameId}_${saveFileName(slot).replace(".lsd", "")}_${stamp}.lsd`;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
