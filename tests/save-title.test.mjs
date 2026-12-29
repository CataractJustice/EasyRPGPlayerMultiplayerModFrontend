import { test } from "node:test";
import assert from "node:assert/strict";
import { readSaveTitle, saveFileName, SAVE_SLOTS } from "../src/save-title.js";

/** LCF's variable length number. */
function ber(value) {
	const bytes = [value & 0x7f];
	for (value = Math.floor(value / 128); value > 0; value = Math.floor(value / 128)) bytes.unshift((value & 0x7f) | 0x80);
	return bytes;
}

const chunk = (id, data) => [...ber(id), ...ber(data.length), ...data];
const text = (value) => [...new TextEncoder().encode(value)];
const double = (value) => {
	const bytes = new Uint8Array(8);
	new DataView(bytes.buffer).setFloat64(0, value, true);
	return [...bytes];
};

function save(titleFields) {
	const title = [...titleFields.flat(), 0];
	return new Uint8Array([
		...ber(11), ...text("LcfSaveData"),
		...chunk(0x65, [1, 2, 3]), // another chunk first: skipped
		...chunk(0x64, title),
	]);
}

test("reads the hero, level, HP, faces and time of a save", () => {
	const bytes = save([
		chunk(0x01, double(45658.75)), // 2025-01-01 18:00, the player's local time
		chunk(0x0b, [0x82, 0xe4, 0x82, 0xdf]), // "ゆめ" in Shift-JIS, like Japanese games
		chunk(0x0c, ber(7)),
		chunk(0x0d, ber(300)),
		chunk(0x15, text("Face1")),
		chunk(0x16, ber(3)),
		chunk(0x17, text("")), // empty face: left out
		chunk(0x19, text("Face3")),
		chunk(0x1a, ber(15)),
	]);
	const title = readSaveTitle(bytes);
	assert.equal(title.heroName, "ゆめ");
	assert.equal(title.level, 7);
	assert.equal(title.hp, 300);
	assert.deepEqual(title.faces, [{ name: "Face1", id: 3 }, { name: "Face3", id: 15 }]);
	assert.equal(title.savedAt.toISOString(), "2025-01-01T18:00:00.000Z");
});

test("UTF-8 names stay UTF-8", () => {
	assert.equal(readSaveTitle(save([chunk(0x0b, text("Ñandú ёж"))])).heroName, "Ñandú ёж");
});

test("files that are not saves give null", () => {
	assert.equal(readSaveTitle(new Uint8Array([1, 2, 3])), null);
	assert.equal(readSaveTitle(new Uint8Array([...ber(11), ...text("LcfDataBase")])), null);
	// Cut in the middle of the title
	assert.equal(readSaveTitle(save([chunk(0x0b, text("Hero"))]).subarray(0, 20)), null);
	assert.equal(readSaveTitle(new Uint8Array(0)), null);
});

test("15 slots named like the game names them", () => {
	assert.equal(SAVE_SLOTS, 15);
	assert.equal(saveFileName(1), "Save01.lsd");
	assert.equal(saveFileName(15), "Save15.lsd");
});
