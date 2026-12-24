import test from "node:test";
import assert from "node:assert/strict";

import { handleChatCommand } from "../src/commands/index.js";
import { partyCommand } from "../src/commands/party.js";

test("party command dispatches valid user-ID subcommands over chat transport", () => {
	const sent = [];
	const shown = [];
	const ctx = {
		showMessage: (msg) => shown.push(msg),
		sendMessage: (msg, isGlobal) => sent.push({ msg, isGlobal }),
	};

	assert.equal(handleChatCommand("/party invite 101", ctx), true);
	assert.equal(handleChatCommand("/party accept 101", ctx), true);
	assert.equal(handleChatCommand("/party promote 102", ctx), true);
	assert.equal(handleChatCommand("/party remove conn-3", ctx), true);
	assert.equal(handleChatCommand("/party list", ctx), true);
	assert.equal(handleChatCommand("/party leave", ctx), true);
	assert.equal(handleChatCommand("/party disband", ctx), true);

	assert.deepEqual(sent, [
		{ msg: "[party]invite 101", isGlobal: false },
		{ msg: "[party]accept 101", isGlobal: false },
		{ msg: "[party]promote 102", isGlobal: false },
		{ msg: "[party]remove conn-3", isGlobal: false },
		{ msg: "[party]list", isGlobal: false },
		{ msg: "[party]leave", isGlobal: false },
		{ msg: "[party]disband", isGlobal: false },
	]);
	assert.equal(shown.length, 0);

	// Rejects non-ID username argument
	handleChatCommand("/party invite Alice", ctx);
	assert.equal(sent.length, 7);
	assert.match(shown[0], /user ID/i);
});

test("party command filters autocomplete by subcommand", async () => {
	const shown = [];
	const sent = [];
	const ctx = {
		showMessage: (msg) => shown.push(msg),
		sendMessage: (msg) => sent.push(msg),
	};

	handleChatCommand("/party", ctx);
	handleChatCommand("/party invite", ctx);
	handleChatCommand("/party list extra", ctx);
	handleChatCommand("/party unknown", ctx);

	assert.equal(sent.length, 0);
	assert.equal(shown.length, 4);

	const subSuggestions = await partyCommand.autocomplete[0]();
	assert.deepEqual(
		subSuggestions.map((s) => s.value),
		["invite", "remove", "promote", "accept", "disband", "leave", "list"]
	);

	const mockState = {
		selfId: "101",
		isInParty: true,
		isLeader: true,
		members: [
			{ id: "101", name: "Alice", accountType: "registered" },
			{ id: "102", name: "Bob", accountType: "registered" },
		],
		invites: [{ id: "103", name: "Charlie", accountType: "registered" }],
	};
	const allPlayers = [
		{ id: "101", name: "Alice", accountType: "registered" },
		{ id: "102", name: "Bob", accountType: "registered" },
		{ id: "103", name: "Charlie", accountType: "registered" },
		{ id: "104", name: "Dave", accountType: "registered" },
	];

	// invite excludes self and existing party members
	const inviteSuggestions = await partyCommand.autocomplete[1]({
		args: ["invite"],
		getPlayers: async () => allPlayers,
		fetchPartyState: async () => mockState,
	});
	assert.deepEqual(
		inviteSuggestions.map((s) => s.value),
		["103", "104"]
	);

	// accept only shows pending invites
	const acceptSuggestions = await partyCommand.autocomplete[1]({
		args: ["accept"],
		getPlayers: async () => allPlayers,
		fetchPartyState: async () => mockState,
	});
	assert.deepEqual(
		acceptSuggestions.map((s) => s.value),
		["103"]
	);

	// remove / promote only show other party members
	const removeSuggestions = await partyCommand.autocomplete[1]({
		args: ["remove"],
		getPlayers: async () => allPlayers,
		fetchPartyState: async () => mockState,
	});
	assert.deepEqual(
		removeSuggestions.map((s) => s.value),
		["102"]
	);

	const promoteSuggestions = await partyCommand.autocomplete[1]({
		args: ["promote"],
		getPlayers: async () => allPlayers,
		fetchPartyState: async () => mockState,
	});
	assert.deepEqual(
		promoteSuggestions.map((s) => s.value),
		["102"]
	);

	const soloSuggestions = await partyCommand.autocomplete[1]({
		args: ["list"],
		getPlayers: async () => allPlayers,
		fetchPartyState: async () => mockState,
	});
	assert.deepEqual(soloSuggestions, []);

	// Fallback to getPlayer().getPartyState() when server state is unavailable (e.g. anonymous user)
	const fallbackAccept = await partyCommand.autocomplete[1]({
		args: ["accept"],
		getPlayers: async () => allPlayers,
		fetchPartyState: async () => {
			throw new Error("unauthenticated");
		},
		getPlayer: () => ({
			getPartyState: () =>
				JSON.stringify({
					selfId: "101",
					isInParty: false,
					leaderId: "0",
					members: [],
					invites: ["103"],
				}),
		}),
	});
	assert.deepEqual(
		fallbackAccept.map((s) => ({ value: s.value, label: s.label })),
		[{ value: "103", label: "Charlie" }]
	);
});
