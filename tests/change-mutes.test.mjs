import assert from "node:assert/strict";
import test from "node:test";
import { handleChatCommand } from "../src/commands/index.js";

test("mute commands validate IDs and mute globally for this game session", () => {
	const messages = [];
	const calls = [];
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({
			muteVariable: (...args) => {
				calls.push(["variable", ...args]);
				return true;
			},
			muteSwitch: (...args) => {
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
	assert.match(messages[0], /Variable #12 muted for this game session/);
	assert.match(messages[1], /Switch #7 muted for this game session/);

	handleChatCommand("/mute-var 0 invalid", context);
	handleChatCommand("/mute-switch nope", context);
	assert.equal(calls.length, 2);
	assert.match(messages[2], /^Usage:/);
	assert.match(messages[3], /^Usage:/);
});

test("mute list commands show global mute descriptions", () => {
	const messages = [];
	const calls = [];
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({
			getMutedVariableList: () => {
				calls.push(["variables"]);
				return JSON.stringify([
					{ id: 12, description: "quest state" },
					{ id: 5, description: "" },
				]);
			},
			getMutedSwitchList: () => {
				calls.push(["switches"]);
				return JSON.stringify([{ id: 7, description: "door locked" }]);
			},
		}),
	};

	handleChatCommand("/mute-var-list", context);
	handleChatCommand("/mute-switch-list", context);

	assert.deepEqual(calls, [["variables"], ["switches"]]);
	assert.deepEqual(messages, [
		"Muted variables:",
		"Variable #12: quest state",
		"Variable #5: (no description)",
		"Muted switches:",
		"Switch #7: door locked",
	]);
});

test("mute list commands reject unknown options and handle empty lists", () => {
	const messages = [];
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({ getMutedVariableList: () => "[]" }),
	};

	handleChatCommand("/mute-var-list all", context);
	handleChatCommand("/mute-var-list", context);

	assert.match(messages[0], /^Usage:/);
	assert.equal(messages[1], "No variables are muted.");
});
