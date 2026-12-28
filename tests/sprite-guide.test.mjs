import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { SPRITE_GUIDES, GUIDE_SHEETS, GUIDE_ANIMATIONS, guideTextKeys, guideImages } from "../src/sprite-guide-content.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const locale = (lang) => JSON.parse(readFileSync(path.join(root, "locales", `${lang}.json`), "utf8"));

test("every sprite window tab has a guide", () => {
	assert.deepEqual(Object.keys(SPRITE_GUIDES).sort(), ["all", "custom", "favorites", "frames", "overrides"]);
});

test("every guide text is translated", () => {
	for (const lang of ["en", "es", "ru"]) {
		const texts = locale(lang);
		const missing = guideTextKeys().filter((key) => typeof texts[key] !== "string" || !texts[key].trim());
		assert.deepEqual(missing, [], `missing in ${lang}.json`);
	}
});

test("translations keep the marks of the English text", () => {
	const en = locale("en");
	const marks = (text) => ({
		bold: (text.match(/\*\*/g) ?? []).length,
		code: (text.match(/`/g) ?? []).length,
		q: (text.match(/\{q\}/g) ?? []).length,
	});
	for (const lang of ["es", "ru"]) {
		const texts = locale(lang);
		for (const key of guideTextKeys().filter((k) => k.startsWith("guide."))) {
			assert.deepEqual(marks(texts[key]), marks(en[key]), `${lang} ${key}`);
		}
	}
});

test("every guide picture is a file of the site, the same for every game", () => {
	for (const file of guideImages()) {
		assert.ok(existsSync(path.join(root, "sprite-guide", file)), file);
	}
});

test("each drawing has one mark for each step under it", () => {
	for (const [tab, guide] of Object.entries(SPRITE_GUIDES)) {
		guide.blocks.forEach((block, index) => {
			if (!block.mock) return;
			const steps = guide.blocks[index + 1]?.steps;
			assert.ok(steps, `${tab} ${block.mock}: no steps after it`);
			assert.equal(block.marks, steps.length, `${tab} ${block.mock}`);
		});
	}
});

test("the animations stay inside their sheets", () => {
	for (const [key, { sheet, frames }] of Object.entries(GUIDE_ANIMATIONS)) {
		const { width, height } = GUIDE_SHEETS[sheet];
		for (const [col, row] of frames) {
			assert.ok(col >= 0 && (col + 1) * 24 <= width && row >= 0 && (row + 1) * 32 <= height, `${key} ${col},${row}`);
		}
	}
});

test("the guide folder holds only pictures the guides use", () => {
	const used = new Set(guideImages());
	const unused = readdirSync(path.join(root, "sprite-guide")).filter((file) => !used.has(file));
	assert.deepEqual(unused, []);
});
