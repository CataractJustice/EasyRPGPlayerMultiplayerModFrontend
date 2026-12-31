import test from "node:test";
import assert from "node:assert/strict";
import { mapLabel } from "../src/map-names.js";

test("the location name from maps.json comes first, with its wiki page", () => {
	assert.deepEqual(mapLabel({ name: "Nexus", wiki: "https://yume.wiki/2kki/The_Nexus" }, "MAP0010", 10), { name: "Nexus", wiki: "https://yume.wiki/2kki/The_Nexus" });
});

test("without a maps.json entry the game's own map name is shown", () => {
	assert.deepEqual(mapLabel(null, "Snow World", 12), { name: "Snow World", wiki: null });
	assert.deepEqual(mapLabel({ name: "  " }, "Snow World", 12), { name: "Snow World", wiki: null });
});

test("without any name the map number is shown, and nothing without a map", () => {
	assert.deepEqual(mapLabel(null, "", 12), { name: "12", wiki: null });
	assert.deepEqual(mapLabel(null, undefined, null), { name: null, wiki: null });
});

test("only web links become wiki links", () => {
	assert.equal(mapLabel({ name: "X", wiki: "javascript:alert(1)" }, "", 1).wiki, null);
});
