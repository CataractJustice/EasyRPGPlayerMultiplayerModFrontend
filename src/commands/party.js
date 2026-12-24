import { getPartyState } from "../api-players.js";

const PLAYER_SUBCOMMANDS = ["invite", "remove", "promote", "accept"];
const SOLO_SUBCOMMANDS = ["disband", "leave", "list"];
const ALL_SUBCOMMANDS = [...PLAYER_SUBCOMMANDS, ...SOLO_SUBCOMMANDS];
const USER_ID_REGEX = /^(?:[0-9]+|conn-[0-9]+)$/;

function toUserSuggestion(player) {
	return {
		kind: "user",
		value: String(player.id),
		label: player.name || String(player.id),
		detail: String(player.id),
		user: {
			id: String(player.id),
			name: player.name,
			accountType: player.accountType,
		},
	};
}

function getLocalPartyState(getPlayer) {
	try {
		const player = typeof getPlayer === "function" ? getPlayer() : null;
		const raw = player?.getPartyState?.() ?? window?.easyrpgPlayer?.getPartyState?.();
		if (typeof raw === "string" && raw) {
			return JSON.parse(raw);
		}
	} catch {
		// ignore
	}
	return null;
}

function getSelfId(serverState, localState) {
	const fromServer = serverState?.selfId ? String(serverState.selfId) : null;
	if (fromServer) return fromServer;
	const fromLocal = localState?.selfId && localState.selfId !== "0" ? String(localState.selfId) : null;
	if (fromLocal) return fromLocal;
	const fromAuth = typeof window !== "undefined" ? window?.EasyRPGMultiplayer?.getAccountId?.() : null;
	return fromAuth ? String(fromAuth) : null;
}

function matchesSelfId(playerId, selfId) {
	if (!selfId) return false;
	const pid = String(playerId);
	const sid = String(selfId);
	return pid === sid || pid === `conn-${sid}` || `conn-${pid}` === sid;
}

async function resolvePartyContext(fetchPartyState, getPlayers, getPlayer) {
	let serverState = null;
	try {
		serverState = await fetchPartyState();
	} catch {
		serverState = null;
	}
	const localState = getLocalPartyState(getPlayer);
	const selfId = getSelfId(serverState, localState);

	const players = await getPlayers();
	const playersById = new Map();
	for (const p of players) {
		const pid = String(p.id);
		playersById.set(pid, p);
		if (pid.startsWith("conn-")) {
			playersById.set(pid.slice(5), p);
		}
	}

	const enrichIds = (ids) =>
		ids.map((id) => {
			const sid = String(id);
			return playersById.get(sid) ?? { id: sid, name: sid, accountType: "anonymous" };
		});

	const members =
		serverState?.members?.length > 0
			? serverState.members
			: localState?.members?.length > 0
				? enrichIds(localState.members)
				: [];

	const invites =
		serverState?.invites?.length > 0
			? serverState.invites
			: localState?.invites?.length > 0
				? enrichIds(localState.invites)
				: [];

	const isInParty = Boolean(serverState?.isInParty || members.length > 1 || localState?.isInParty);
	const isLeader =
		serverState?.isInParty
			? Boolean(serverState.isLeader)
			: localState?.leaderId
				? matchesSelfId(localState.leaderId, selfId)
				: false;

	return { selfId, isInParty, isLeader, members, invites, players };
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
		1: async ({ args, getPlayers, getPlayer, fetchPartyState = getPartyState }) => {
			const sub = String(args?.[0] || "").toLowerCase();
			if (!PLAYER_SUBCOMMANDS.includes(sub)) {
				return [];
			}

			const { selfId, isInParty, isLeader, members, invites, players } =
				await resolvePartyContext(fetchPartyState, getPlayers, getPlayer);

			if (sub === "accept") {
				return invites.map(toUserSuggestion);
			}

			if (sub === "remove" || sub === "promote") {
				if (!isInParty || !isLeader) {
					return [];
				}
				return members
					.filter((member) => !matchesSelfId(member.id, selfId))
					.map(toUserSuggestion);
			}

			// invite: players in game who are not self and not already in the party
			const memberIds = new Set(members.map((m) => String(m.id)));
			return players
				.filter((player) => {
					const pid = String(player.id);
					if (matchesSelfId(pid, selfId)) return false;
					if (memberIds.has(pid)) return false;
					return true;
				})
				.map(toUserSuggestion);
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
			const targetId = String(args[1] || "").trim();
			if (args.length !== 2 || !targetId) {
				context.showMessage(`Usage: /party ${sub} <player>`);
				return;
			}
			if (!USER_ID_REGEX.test(targetId)) {
				context.showMessage("Please select a player from autocomplete or enter a valid user ID.");
				return;
			}
			if (typeof context.sendMessage !== "function") {
				context.showMessage("Party commands are unavailable right now.");
				return;
			}
			context.sendMessage(`[party]${sub} ${targetId}`, false);
			return;
		}

		context.showMessage(`Usage: ${partyCommand.usage}`);
	},
};
