import assert from "node:assert/strict";
import test from "node:test";
import { handleChatCommand } from "../src/commands/index.js";
import {
	importSyncRulesCommand,
	eventMovementBlacklistCommand,
	uploadSyncRulesCommand,
} from "../src/commands/sync-rules.js";
import {
	defaultSyncRules,
	loadSyncRules,
	normalizeSyncRules,
	saveSyncRules,
} from "../src/sync-rules.js";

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

function createPlayer() {
	let syncEnabled = true;
	const calls = [];
	return {
		calls,
		getVariableSwitchSyncEnabled: () => syncEnabled,
		setVariableSwitchSyncEnabled: (value) => { syncEnabled = value; },
		setVariableSyncWhitelist: (value) => { calls.push(["variables", JSON.parse(value)]); return true; },
		setSwitchSyncWhitelist: (value) => { calls.push(["switches", JSON.parse(value)]); return true; },
		setMutedVariables: () => true,
		setMutedSwitches: () => true,
		setEventLoggingConfiguration: (value) => {
			calls.push(["eventLogging", JSON.parse(value)]);
			return true;
		},
		setEventPageSyncConfiguration: (value) => {
			calls.push(["eventPageSync", JSON.parse(value)]);
			return true;
		},
		setEventMovementSyncBlacklist: (value) => {
			calls.push(["eventMovementBlacklist", JSON.parse(value)]);
			return true;
		},
		sendInitialVariableSwitchSync() { calls.push(["send"]); },
	};
}

test("sync rules persist separately by game and validate imported IDs", () => {
	const restoreStorage = installStorage();
	const first = defaultSyncRules("game-a");
	first.variables = [3, 10000, 3];
	first.mutedVariables = [{ id: 8, description: "quest flag" }];
	first.eventLogging = [{ mapId: 12, eventIds: [9, 3, 9] }];
	first.eventPageSync = [{
		mapId: 12,
		events: [
			{ eventId: 12, pageIds: [5, 0, 5] },
			{ eventId: 4, pageIds: [1, 0, 1] },
			{ eventId: 12, pageIds: [3] },
		],
	}];
	first.eventMovementBlacklist = [{ mapId: 12, eventIds: [5, 3, 5] }];
	saveSyncRules("game-a", first);

	assert.deepEqual(loadSyncRules("game-a").variables, [3, 10000]);
	assert.deepEqual(loadSyncRules("game-a").eventLogging, [{ mapId: 12, eventIds: [3, 9] }]);
	assert.deepEqual(loadSyncRules("game-a").eventPageSync, [{
		mapId: 12,
		events: [
			{ eventId: 4, pageIds: [0, 1] },
			{ eventId: 12, pageIds: [0, 3, 5] },
		],
	}]);
	assert.deepEqual(loadSyncRules("game-a").eventMovementBlacklist, [{ mapId: 12, eventIds: [3, 5] }]);
	assert.deepEqual(loadSyncRules("game-b").variables, []);
	assert.deepEqual(loadSyncRules("game-b").eventLogging, []);
	assert.deepEqual(loadSyncRules("game-b").eventPageSync, []);
	assert.deepEqual(loadSyncRules("game-b").eventMovementBlacklist, []);
	assert.throws(
		() => normalizeSyncRules({ ...first, switches: [10001] }, "game-a"),
		/valid range/
	);
	assert.throws(
		() => normalizeSyncRules({
			...first,
			eventMovementBlacklist: [{ mapId: 12, eventIds: [65536] }],
		}, "game-a"),
		/invalid event ID/
	);
	assert.throws(
		() => normalizeSyncRules({
			...first,
			eventPageSync: [{ mapId: 12, events: [{ eventId: 4, pageIds: [65536] }] }],
		}, "game-a"),
		/invalid page ID/
	);
	assert.deepEqual(
		normalizeSyncRules({
			...first,
			eventPageSync: [{ mapId: 12, eventIds: [4] }],
		}, "game-a").eventPageSync,
		[]
	);
	restoreStorage();
});

test("event-movement-blacklist edits the current map and validates packet event IDs", () => {
	const restoreStorage = installStorage();
	const gameId = "movement-blacklist-game";
	const player = createPlayer();
	const messages = [];
	const context = {
		gameId,
		mapId: 12,
		showMessage: (message) => messages.push(message),
		getPlayer: () => player,
	};

	eventMovementBlacklistCommand.run(context, ["add", "9"]);
	eventMovementBlacklistCommand.run({ ...context, mapId: 15 }, ["add", "3"]);
	eventMovementBlacklistCommand.run(context, ["remove", "9"]);
	assert.deepEqual(loadSyncRules(gameId).eventMovementBlacklist, [
		{ mapId: 15, eventIds: [3] },
	]);
	assert.deepEqual(
		player.calls.filter(([kind]) => kind === "eventMovementBlacklist").at(-1)[1],
		[{ mapId: 15, eventIds: [3] }]
	);
	assert.match(messages[0], /Event #9 on map #12 added/);
	eventMovementBlacklistCommand.run(context, ["add", "65536"]);
	assert.match(messages.at(-1), /^Usage:/);
	restoreStorage();
});

test("event-page-sync requires and enforces per-event page allowlists", () => {
	const restoreStorage = installStorage();
	const gameId = "event-page-sync-game";
	const player = createPlayer();
	const messages = [];
	const context = {
		gameId,
		mapId: 12,
		showMessage: (message) => messages.push(message),
		getPlayer: () => player,
	};

	handleChatCommand("/event-page-sync enable 7 0 1 5", context);
	handleChatCommand("/event-page-sync enable 9 2", { ...context, mapId: 15 });
	handleChatCommand("/event-page-sync disable 7 1", context);
	assert.deepEqual(loadSyncRules(gameId).eventPageSync, [
		{ mapId: 12, events: [{ eventId: 7, pageIds: [0, 5] }] },
		{ mapId: 15, events: [{ eventId: 9, pageIds: [2] }] },
	]);
	assert.deepEqual(
		player.calls.filter(([kind]) => kind === "eventPageSync").at(-1)[1],
		[
			{ mapId: 12, events: [{ eventId: 7, pageIds: [0, 5] }] },
			{ mapId: 15, events: [{ eventId: 9, pageIds: [2] }] },
		]
	);
	assert.match(messages[0], /Event #7 on map #12 now syncs allowed pages: 0, 1, 5/);
	handleChatCommand("/event-page-sync enable 7", context);
	assert.match(messages.at(-1), /^Usage:/);
	handleChatCommand("/event-page-sync enable 7 65536", context);
	assert.match(messages.at(-1), /^Usage:/);
	handleChatCommand("/event-page-sync disable 7", context);
	assert.deepEqual(loadSyncRules(gameId).eventPageSync, [
		{ mapId: 15, events: [{ eventId: 9, pageIds: [2] }] },
	]);
	handleChatCommand("/event-page-sync enable 10001 0", context);
	assert.match(messages.at(-1), /^Usage:/);
	restoreStorage();
});

test("var-sync and switch-sync modify per-game whitelists and send initial values", () => {
	const restoreStorage = installStorage();
	const gameId = "sync-command-game";
	const player = createPlayer();
	const messages = [];
	const context = {
		gameId,
		showMessage: (message) => messages.push(message),
		getPlayer: () => player,
	};

	handleChatCommand("/var-sync enable 12", context);
	handleChatCommand("/switch-sync enable 9", context);
	handleChatCommand("/var-sync disable 12", context);
	assert.deepEqual(loadSyncRules(gameId).variables, []);
	assert.deepEqual(loadSyncRules(gameId).switches, [9]);
	assert.deepEqual(player.calls.filter(([kind]) => kind === "variables").map(([, ids]) => ids), [[12], [12], []]);
	assert.deepEqual(player.calls.filter(([kind]) => kind === "switches").map(([, ids]) => ids), [[], [9], [9]]);
	assert.equal(player.calls.filter(([kind]) => kind === "send").length, 3);

	handleChatCommand("/switch-sync enable 10001", context);
	assert.match(messages.at(-1), /^Usage:/);
	restoreStorage();
});

test("event-logging enables IDs for the current map only", () => {
	const restoreStorage = installStorage();
	const gameId = "event-logging-game";
	const player = createPlayer();
	const messages = [];
	const context = {
		gameId,
		mapId: 12,
		showMessage: (message) => messages.push(message),
		getPlayer: () => player,
	};

	handleChatCommand("/event-logging enable 7", context);
	handleChatCommand("/event-logging enable 11", { ...context, mapId: 15 });
	handleChatCommand("/event-logging disable 7", context);
	handleChatCommand("/event-logging enable 10001", { ...context, mapId: 20 });

	assert.deepEqual(loadSyncRules(gameId).eventLogging, [
		{ mapId: 15, eventIds: [11] },
		{ mapId: 20, eventIds: [10001] },
	]);
	assert.match(messages[0], /Event #7 on map #12 added/);
	assert.match(messages[2], /Event #7 on map #12 removed/);
	assert.deepEqual(
		player.calls.filter(([kind]) => kind === "eventLogging").at(-1)[1],
		[
			{ mapId: 15, eventIds: [11] },
			{ mapId: 20, eventIds: [10001] },
		]
	);
	handleChatCommand("/event-logging enable 0", context);
	assert.match(messages.at(-1), /^Usage:/);
	restoreStorage();
});

test("import-sync-rules applies uploaded rules to the current game", async () => {
	const restoreStorage = installStorage();
	const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
	const nodes = [];
	const documentMock = {
		body: { append() {} },
		createElement(tag) {
			const node = {
				tag,
				children: [],
				handlers: new Map(),
				setAttribute() {},
				addEventListener(name, callback) { this.handlers.set(name, callback); },
				append(...children) { this.children.push(...children); },
				remove() { this.removed = true; },
				showModal() { this.open = true; },
				close() {
					this.open = false;
					this.handlers.get("close")?.();
				},
			};
			nodes.push(node);
			return node;
		},
	};
	Object.defineProperty(globalThis, "document", { configurable: true, value: documentMock });

	let enabled = true;
	const player = {
		getVariableSwitchSyncEnabled: () => enabled,
		setVariableSwitchSyncEnabled: (value) => { enabled = value; },
		setVariableSyncWhitelist: () => true,
		setSwitchSyncWhitelist: () => true,
		setMutedVariables: () => true,
		setMutedSwitches: () => true,
		setEventLoggingConfiguration: () => true,
		setEventPageSyncConfiguration: () => true,
		setEventMovementSyncBlacklist: () => true,
		sendInitialVariableSwitchSync() {},
	};
	const gameId = "import-game";
	const messages = [];
	importSyncRulesCommand.run({
		gameId,
		getPlayer: () => player,
		showMessage: (message) => messages.push(message),
	}, []);

	const input = nodes.find((node) => node.tag === "input");
	const importButton = nodes.find((node) => node.textContent === "Import");
	input.files = [{
		text: async () => JSON.stringify({
			...defaultSyncRules("exported-game", false),
			variables: [10000],
			mutedVariables: [{ id: 8, description: "quest flag" }],
		}),
	}];
	await importButton.handlers.get("click")();

	assert.equal(enabled, false);
	assert.deepEqual(loadSyncRules(gameId).variables, [10000]);
	assert.deepEqual(loadSyncRules(gameId).mutedVariables, [{ id: 8, description: "quest flag" }]);
	assert.match(messages[0], /Imported sync rules for import-game/);
	assert.equal(nodes.find((node) => node.tag === "dialog").removed, true);

	if (documentDescriptor) Object.defineProperty(globalThis, "document", documentDescriptor);
	else delete globalThis.document;
	restoreStorage();
});

test("upload-sync-rules sends the current game's rules only for moderators", async () => {
	const restoreStorage = installStorage();
	const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
	const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
	const calls = [];
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			location: { protocol: "https:", host: "example.test" },
			EasyRPGMultiplayer: { getRole: () => 1 },
		},
	});
	globalThis.fetch = async (url, options) => {
		calls.push({ url: String(url), options });
		return {
			ok: true,
			json: async () => ({ rules: JSON.parse(options.body).rules, updatedAt: 1 }),
		};
	};
	const player = createPlayer();
	const messages = [];
	await uploadSyncRulesCommand.run({
		gameId: "upload-game",
		getPlayer: () => player,
		showMessage: (message) => messages.push(message),
	}, []);

	assert.equal(calls.length, 1);
	assert.match(calls[0].url, /\/api\/sync-rules\?game=upload-game$/);
	assert.equal(calls[0].options.method, "POST");
	assert.equal(JSON.parse(calls[0].options.body).rules.gameId, "upload-game");
	assert.match(messages[0], /Uploaded sync rules for upload-game/);

	window.EasyRPGMultiplayer.getRole = () => 0;
	await uploadSyncRulesCommand.run({
		gameId: "upload-game",
		getPlayer: () => player,
		showMessage: (message) => messages.push(message),
	}, []);
	assert.equal(calls.length, 1);
	assert.match(messages.at(-1), /Moderator or admin permission/);

	if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor);
	else delete globalThis.window;
	if (fetchDescriptor) Object.defineProperty(globalThis, "fetch", fetchDescriptor);
	else delete globalThis.fetch;
	restoreStorage();
});
