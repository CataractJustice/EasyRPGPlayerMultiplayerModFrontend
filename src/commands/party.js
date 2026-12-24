const PLAYER_SUBCOMMANDS = ["invite", "remove", "promote", "accept"];
const SOLO_SUBCOMMANDS = ["disband", "leave", "list"];
const ALL_SUBCOMMANDS = [...PLAYER_SUBCOMMANDS, ...SOLO_SUBCOMMANDS];

async function getPlayerSuggestions(getPlayers) {
	const players = await getPlayers();
	return players.map((player) => ({
		kind: "user",
		value: String(player.id),
		label: player.name || String(player.id),
		detail: String(player.id),
		user: {
			id: String(player.id),
			name: player.name,
			accountType: player.accountType,
		},
	}));
}

export const partyCommand = {
	name: "party",
	description: "Manage your temporary multiplayer party.",
	usage: "/party <invite|remove|promote|accept> <player> or /party <disband|leave|list>",
	details: [
		"invite <player>: Create a party (you as leader) and invite a player.",
		"accept <player>: Accept an invitation from a player.",
		"remove <player>: Remove a player from your party (leader only).",
		"promote <player>: Transfer party leadership to another member (leader only).",
		"disband: Disband the party (leader only).",
		"leave: Leave your current party.",
		"list: List current party members.",
	],
	autocomplete: {
		0: async () =>
			ALL_SUBCOMMANDS.map((sub) => ({
				kind: "command",
				value: sub,
				label: sub,
				detail: PLAYER_SUBCOMMANDS.includes(sub) ? "<player>" : "",
			})),
		1: async ({ args, getPlayers }) => {
			const sub = String(args?.[0] || "").toLowerCase();
			if (!PLAYER_SUBCOMMANDS.includes(sub)) {
				return [];
			}
			return getPlayerSuggestions(getPlayers);
		},
	},
	run(context, args) {
		if (args.length === 0) {
			context.showMessage(`Usage: ${partyCommand.usage}`);
			return;
		}

		const sub = String(args[0]).toLowerCase();
		if (SOLO_SUBCOMMANDS.includes(sub)) {
			if (args.length !== 1) {
				context.showMessage(`Usage: /party ${sub}`);
				return;
			}
			if (typeof context.sendMessage !== "function") {
				context.showMessage("Party commands are unavailable right now.");
				return;
			}
			context.sendMessage(`[party]${sub}`, false);
			return;
		}

		if (PLAYER_SUBCOMMANDS.includes(sub)) {
			if (args.length !== 2 || !args[1].trim()) {
				context.showMessage(`Usage: /party ${sub} <player>`);
				return;
			}
			if (typeof context.sendMessage !== "function") {
				context.showMessage("Party commands are unavailable right now.");
				return;
			}
			context.sendMessage(`[party]${sub} ${args[1].trim()}`, false);
			return;
		}

		context.showMessage(`Usage: ${partyCommand.usage}`);
	},
};
