import test from "node:test";
import assert from "node:assert/strict";

import { handleChatCommand } from "../src/commands/index.js";
import { partyCommand } from "../src/commands/party.js";

test("party command dispatches valid subcommands over chat transport", () => {
	const sent = [];
	const shown = [];
	const ctx = {
		showMessage: (msg) => shown.push(msg),
		sendMessage: (msg, isGlobal) => sent.push({ msg, isGlobal }),
	};

	assert.equal(handleChatCommand("/party invite Alice", ctx), true);
	assert.equal(handleChatCommand("/party accept Alice", ctx), true);
	assert.equal(handleChatCommand("/party promote Bob", ctx), true);
	assert.equal(handleChatCommand("/party remove Bob", ctx), true);
	assert.equal(handleChatCommand("/party list", ctx), true);
	assert.equal(handleChatCommand("/party leave", ctx), true);
	assert.equal(handleChatCommand("/party disband", ctx), true);

	assert.deepEqual(sent, [
		{ msg: "[party]invite Alice", isGlobal: false },
		{ msg: "[party]accept Alice", isGlobal: false },
		{ msg: "[party]promote Bob", isGlobal: false },
		{ msg: "[party]remove Bob", isGlobal: false },
		{ msg: "[party]list", isGlobal: false },
		{ msg: "[party]leave", isGlobal: false },
		{ msg: "[party]disband", isGlobal: false },
	]);
	assert.equal(shown.length, 0);
});

test("party command validates arguments and provides subcommand autocomplete", async () => {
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
	assert.match(shown[0], /Usage:/);
	assert.match(shown[1], /Usage: \/party invite <player>/);
	assert.match(shown[2], /Usage: \/party list/);
	assert.match(shown[3], /Usage:/);

	const subSuggestions = await partyCommand.autocomplete[0]();
	assert.deepEqual(
		subSuggestions.map((s) => s.value),
		["invite", "remove", "promote", "accept", "disband", "leave", "list"]
	);

	const playerSuggestions = await partyCommand.autocomplete[1]({
		args: ["invite"],
		getPlayers: async () => [{ id: "101", name: "Alice", accountType: "registered" }],
	});
	assert.equal(playerSuggestions.length, 1);
	assert.equal(playerSuggestions[0].value, "101");

	const soloSuggestions = await partyCommand.autocomplete[1]({
		args: ["list"],
		getPlayers: async () => [{ id: "101", name: "Alice", accountType: "registered" }],
	});
	assert.deepEqual(soloSuggestions, []);
});
