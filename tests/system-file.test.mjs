import test from "node:test";
import assert from "node:assert/strict";
import { findSystemFile } from "../src/system-theme.js";

const cache = { "2i9_sys_dasu": "2i9_sys_DASU.png", "2i9_sys_dasu.png": "2i9_sys_DASU.png", "system": "System.xyz" };

test("a theme name in any case finds its file", () => {
	assert.equal(findSystemFile(cache, "2i9_sys_DASU"), "2i9_sys_DASU.png");
	assert.equal(findSystemFile(cache, "System"), "System.xyz");
});

test("a theme name with an extension finds its file", () => {
	assert.equal(findSystemFile(cache, "2i9_sys_DASU.PNG"), "2i9_sys_DASU.png");
	assert.equal(findSystemFile(cache, "system.bmp"), "System.xyz");
});

test("an unknown theme finds nothing", () => {
	assert.equal(findSystemFile(cache, "missing"), null);
	assert.equal(findSystemFile(undefined, "System"), null);
});
