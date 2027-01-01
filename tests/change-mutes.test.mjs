import assert from "node:assert/strict";
import test from "node:test";
import { handleChatCommand } from "../src/commands/index.js";

test("mute commands validate IDs and pass descriptions to the current-map player API", () => {
	const messages = [];
	const calls = [];
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({
			muteVariableForCurrentMap: (...args) => {
				calls.push(["variable", ...args]);
				return true;
			},
			muteSwitchForCurrentMap: (...args) => {
				calls.push(["switch", ...args]);
				return true;
			},
		}),
	};

	handleChatCommand('/mute-var 12 "quest state"', context);
	handleChatCommand("/mute-switch 7 door locked", context);
	assert.deepEqual(calls, [
		["variable", 12, "quest state"],
		["switch", 7, "door locked"],
	]);
	assert.match(messages[0], /Variable #12 muted on the current map/);
	assert.match(messages[1], /Switch #7 muted on the current map/);

	handleChatCommand("/mute-var 0 invalid", context);
	handleChatCommand("/mute-switch nope", context);
	assert.equal(calls.length, 2);
	assert.match(messages[2], /^Usage:/);
	assert.match(messages[3], /^Usage:/);
});

test("mute list commands show descriptions and all-map scope", () => {
	const messages = [];
	const calls = [];
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({
			getMutedVariableList: (allMaps) => {
				calls.push(["variables", allMaps]);
				return JSON.stringify([
					{ mapId: 3, id: 12, description: "quest state" },
					{ mapId: 8, id: 5, description: "" },
				]);
			},
			getMutedSwitchList: (allMaps) => {
				calls.push(["switches", allMaps]);
				return JSON.stringify([{ mapId: 3, id: 7, description: "door locked" }]);
			},
		}),
	};

	handleChatCommand("/mute-var-list", context);
	handleChatCommand("/mute-switch-list all", context);

	assert.deepEqual(calls, [["variables", false], ["switches", true]]);
	assert.deepEqual(messages, [
		"Muted variables on the current map:",
		"Map 3 - variable #12: quest state",
		"Map 8 - variable #5: (no description)",
		"Muted switches across all maps:",
		"Map 3 - switch #7: door locked",
	]);
});

test("mute list commands reject unknown options and handle empty lists", () => {
	const messages = [];
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({ getMutedVariableList: () => "[]" }),
	};

	handleChatCommand("/mute-var-list other", context);
	handleChatCommand("/mute-var-list", context);

	assert.match(messages[0], /^Usage:/);
	assert.equal(messages[1], "No variables are muted on the current map.");
});
