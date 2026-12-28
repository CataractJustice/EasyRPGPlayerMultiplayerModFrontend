import assert from "node:assert/strict";
import test from "node:test";
import { buildGraphModel, formatAxisTimestamp } from "../src/player-count-graph.js";

test("buildGraphModel returns hasData false for empty points", () => {
	const model = buildGraphModel([], "24h");
	assert.equal(model.hasData, false);
	assert.equal(model.countPath, "");
	assert.equal(model.avgPath, "");
	assert.equal(model.areaPath, "");
});

test("buildGraphModel builds paths and ticks for multiple points", () => {
	const base = 1_700_000_000_000;
	const points = [
		{ t: base, count: 2, avg: 2 },
		{ t: base + 60_000, count: 6, avg: 4 },
		{ t: base + 120_000, count: 10, avg: 6 }
	];

	const model = buildGraphModel(points, "2h");
	assert.equal(model.hasData, true);
	assert.equal(model.maxVal, 10);
	assert.match(model.countPath, /^M .+ L .+ L .+$/);
	assert.match(model.avgPath, /^M .+ L .+ L .+$/);
	assert.match(model.areaPath, /Z$/);
	assert.equal(model.yTicks.length, 3);
	assert.deepEqual(model.yTicks.map((t) => t.value), [0, 5, 10]);
	assert.equal(model.xTicks.length, 3);
});

test("buildGraphModel spans a single point horizontally across the plot", () => {
	const model = buildGraphModel([{ t: 1_700_000_000_000, count: 3, avg: 3 }], "24h");
	assert.equal(model.hasData, true);
	assert.match(model.countPath, /^M .+ L .+$/);
	assert.equal(model.xTicks.length, 1);
});

test("formatAxisTimestamp formats time for 2h/24h and date for 1w", () => {
	const ts = new Date(2026, 11, 28, 14, 5, 0).getTime();
	assert.equal(formatAxisTimestamp(ts, "2h"), "14:05");
	assert.equal(formatAxisTimestamp(ts, "24h"), "14:05");
	assert.equal(formatAxisTimestamp(ts, "1w"), "12/28");
});
