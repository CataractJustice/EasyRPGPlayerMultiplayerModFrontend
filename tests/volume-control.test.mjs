import { test } from "node:test";
import assert from "node:assert/strict";
import { VOLUME_KEYS, clampVolume, readVolumes, saveVolumes } from "../src/volume-control.js";

function memoryStorage(initial = {}) {
	const data = { ...initial };
	return { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

test("volume keys are the engine's setting keys", () => {
	assert.equal(VOLUME_KEYS.master, "MultiplayerSettings[Master volume]");
	assert.equal(VOLUME_KEYS.bgm, "MultiplayerSettings[BGM volume]");
	assert.equal(VOLUME_KEYS.sfx, "MultiplayerSettings[Game SFX volume]");
});

test("clampVolume keeps 0-100", () => {
	assert.equal(clampVolume(-5), 0);
	assert.equal(clampVolume(140), 100);
	assert.equal(clampVolume("37"), 37);
	assert.equal(clampVolume("x"), 100);
});

test("readVolumes defaults to 100 and reads stored values", () => {
	assert.deepEqual(readVolumes(memoryStorage()), { master: 100, bgm: 100, sfx: 100 });
	const storage = memoryStorage({ [VOLUME_KEYS.master]: "40", [VOLUME_KEYS.bgm]: "250", [VOLUME_KEYS.sfx]: "junk" });
	assert.deepEqual(readVolumes(storage), { master: 40, bgm: 100, sfx: 100 });
});

test("saveVolumes writes every key", () => {
	const storage = memoryStorage();
	saveVolumes({ master: 10, bgm: 20, sfx: 30 }, storage);
	assert.deepEqual(readVolumes(storage), { master: 10, bgm: 20, sfx: 30 });
});
