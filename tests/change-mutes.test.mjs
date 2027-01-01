import assert from "node:assert/strict";
import test from "node:test";
import { handleChatCommand } from "../src/commands/index.js";
import { loadSyncRules, saveSyncRules } from "../src/sync-rules.js";

function installStorage() {
	const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
	const values = new Map();
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value: {
			getItem: (key) => values.get(key) ?? null,
			setItem: (key, value) => values.set(key, String(value)),
			removeItem: (key) => values.delete(key),
		},
	});
	return () => {
		if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
		else delete globalThis.localStorage;
	};
}

function createSyncPlayer() {
	let syncEnabled = true;
	return {
		getVariableSwitchSyncEnabled: () => syncEnabled,
		setVariableSwitchSyncEnabled: (enabled) => { syncEnabled = enabled; },
		setVariableSyncWhitelist: () => true,
		setSwitchSyncWhitelist: () => true,
		setMutedVariables: () => true,
		setMutedSwitches: () => true,
		setEventLoggingConfiguration: () => true,
		setEventPageSyncConfiguration: () => true,
		setEventMovementSyncBlacklist: () => true,
		sendInitialVariableSwitchSync() {},
	};
}

test("mute commands validate IDs and mute globally for this game session", () => {
	const restoreStorage = installStorage();
	const messages = [];
	const context = {
		gameId: "test-mutes",
		showMessage: (message) => messages.push(message),
		getPlayer: createSyncPlayer,
	};

	handleChatCommand('/mute-var 12 "quest state"', context);
	handleChatCommand("/mute-switch 7 door locked", context);
	assert.deepEqual(loadSyncRules(context.gameId).mutedVariables, [{ id: 12, description: "quest state" }]);
	assert.deepEqual(loadSyncRules(context.gameId).mutedSwitches, [{ id: 7, description: "door locked" }]);
	assert.match(messages[0], /Variable #12 muted for this game session/);
	assert.match(messages[1], /Switch #7 muted for this game session/);

	handleChatCommand("/mute-var 0 invalid", context);
	handleChatCommand("/mute-switch nope", context);
	assert.match(messages[2], /^Usage:/);
	assert.match(messages[3], /^Usage:/);
	restoreStorage();
});

test("mute list commands show global mute descriptions", () => {
	const restoreStorage = installStorage();
	const messages = [];
	const gameId = "test-list";
	saveSyncRules(gameId, {
		version: 1,
		gameId,
		syncEnabled: true,
		variables: [],
		switches: [],
		mutedVariables: [{ id: 12, description: "quest state" }, { id: 5, description: "" }],
		mutedSwitches: [{ id: 7, description: "door locked" }],
	});
	const context = {
		gameId,
		showMessage: (message) => messages.push(message),
	};

	handleChatCommand("/mute-var-list", context);
	handleChatCommand("/mute-switch-list", context);

	assert.deepEqual(messages, [
		"Muted variables:",
		"Variable #5: (no description)",
		"Variable #12: quest state",
		"Muted switches:",
		"Switch #7: door locked",
	]);
	restoreStorage();
});

test("mute list commands reject unknown options and handle empty lists", () => {
	const restoreStorage = installStorage();
	const messages = [];
	const context = {
		gameId: "test-empty",
		showMessage: (message) => messages.push(message),
	};

	handleChatCommand("/mute-var-list all", context);
	handleChatCommand("/mute-var-list", context);

	assert.match(messages[0], /^Usage:/);
	assert.equal(messages[1], "No variables are muted.");
	restoreStorage();
});
