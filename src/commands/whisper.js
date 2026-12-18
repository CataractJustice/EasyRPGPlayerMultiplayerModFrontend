import { getPlayerList } from "../api-players.js";

export const whisperCommand = {
	name: "w",
	description: "Send a personal message to a player in this game.",
	usage: "/w <userid|username> <message>",
	details: [
		"Only players currently in this game can receive personal messages.",
	],
	autocomplete: {
		0: async ({ getPlayers }) => (await getPlayers()).map((player) => ({
			kind: "user",
			value: String(player.id),
			label: player.name || String(player.id),
			detail: String(player.id),
			user: {
				id: String(player.id),
				name: player.name,
				accountType: player.accountType,
			},
		})),
	},
	async run(context, args) {
		if (args.length < 2 || !args.slice(1).join(" ").trim()) {
			context.showMessage(`Usage: ${whisperCommand.usage}`);
			return;
		}

		let players;
		try {
			players = await getPlayerList("game");
		} catch {
			context.showMessage("Could not load the in-game player list. Please try again.");
			return;
		}

		const target = args[0];
		const byId = players.find((player) => String(player.id) === target);
		const byName = players.filter((player) =>
			typeof player.name === "string" && player.name.toLowerCase() === target.toLowerCase()
		);
		const matches = byId ? [byId] : byName;

		if (matches.length === 0) {
			context.showMessage(`No player named or identified by "${target}" is currently in this game.`);
			return;
		}
		if (matches.length > 1) {
			context.showMessage(`More than one player is named "${target}". Use their user ID instead.`);
			return;
		}
		if (typeof context.sendMessage !== "function") {
			context.showMessage("Personal messages are unavailable right now.");
			return;
		}

		const message = args.slice(1).join(" ").trim();
		context.sendMessage(`[pm${matches[0].id}]${message}`, false);
		context.showMessage(`Personal message sent to ${matches[0].name || matches[0].id}.`);
	},
};
