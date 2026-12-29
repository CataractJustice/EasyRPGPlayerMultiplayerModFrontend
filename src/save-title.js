/**
 * What the game's file screen shows about a save (.lsd): the hero's name, level and HP,
 * the faces of the party and when it was saved. Read from the "save title" chunk of the
 * file, like liblcf (lcf/lsd/chunks.h: ChunkSave::title = 0x64, ChunkSaveTitle).
 *
 * No DOM here, so it can be tested in Node.
 */

/** Save slots of the game's file screen (EasyRPG's default number of save files). */
export const SAVE_SLOTS = 15;

/** Name of the file of a slot (1 based): Save01.lsd ... Save15.lsd */
export function saveFileName(slot) {
	return `Save${String(slot).padStart(2, "0")}.lsd`;
}

const HEADER = "LcfSaveData";
const CHUNK_TITLE = 0x64;
const TITLE = {
	timestamp: 0x01,
	heroName: 0x0b,
	heroLevel: 0x0c,
	heroHp: 0x0d,
	faceNames: [0x15, 0x17, 0x19, 0x1b],
	faceIds: [0x16, 0x18, 0x1a, 0x1c],
};

/** Reads LCF's variable length numbers (7 bits per byte, high bit: more bytes follow). */
class Reader {
	constructor(bytes, start = 0, end = bytes.length) {
		this.bytes = bytes;
		this.pos = start;
		this.end = end;
	}

	ber() {
		let value = 0;
		for (let i = 0; i < 5; i++) {
			if (this.pos >= this.end) throw new RangeError("end of data");
			const byte = this.bytes[this.pos++];
			value = value * 128 + (byte & 0x7f);
			if (!(byte & 0x80)) return value;
		}
		throw new RangeError("number too long");
	}

	take(length) {
		if (length > this.end - this.pos) throw new RangeError("end of data");
		const data = this.bytes.subarray(this.pos, this.pos + length);
		this.pos += length;
		return data;
	}
}

const utf8 = new TextDecoder("utf-8", { fatal: true });
let shiftJis = null;

/** Text of a save: UTF-8 when it is valid UTF-8, else Shift-JIS (the encoding of Japanese RPG Maker games). */
export function decodeText(bytes) {
	try {
		return utf8.decode(bytes);
	} catch {
		shiftJis ??= new TextDecoder("shift_jis");
		return shiftJis.decode(bytes);
	}
}

/** RPG Maker keeps the time as a Delphi date: days since 1899-12-30, in the player's local time. */
function fromDelphiDate(days) {
	if (!Number.isFinite(days) || days <= 0) return null;
	return new Date(Math.round((days - 25569) * 86400000));
}

/**
 * The title of a save, or null when the bytes are not a save the game could read.
 *
 * @param {Uint8Array} bytes
 * @returns {{heroName: string, level: number, hp: number, faces: {name: string, id: number}[], savedAt: Date|null}|null}
 *   `faces`: the party's faces, without the empty ones. `savedAt`: the local time of the
 *   save, written as if it were UTC (format it with timeZone "UTC").
 */
export function readSaveTitle(bytes) {
	try {
		const file = new Reader(bytes);
		const headerLength = file.ber();
		if (decodeText(file.take(headerLength)) !== HEADER) return null;

		while (file.pos < file.end) {
			const id = file.ber();
			const size = file.ber();
			if (size > file.end - file.pos) return null; // cut short
			if (id !== CHUNK_TITLE) {
				file.take(size);
				continue;
			}
			const title = new Reader(bytes, file.pos, file.pos + size);
			const fields = new Map();
			while (title.pos < title.end) {
				const field = title.ber();
				if (field === 0) break;
				fields.set(field, title.take(title.ber()));
			}
			const number = (field) => (fields.has(field) ? new Reader(fields.get(field)).ber() : 0);
			const text = (field) => (fields.has(field) ? decodeText(fields.get(field)) : "");
			const faces = TITLE.faceNames
				.map((field, index) => ({ name: text(field), id: number(TITLE.faceIds[index]) }))
				.filter((face) => face.name);
			const timestamp = fields.get(TITLE.timestamp);
			const days = timestamp?.length === 8 ? new DataView(timestamp.buffer, timestamp.byteOffset, 8).getFloat64(0, true) : 0;
			return { heroName: text(TITLE.heroName), level: number(TITLE.heroLevel), hp: number(TITLE.heroHp), faces, savedAt: fromDelphiDate(days) };
		}
		return null;
	} catch {
		return null;
	}
}
