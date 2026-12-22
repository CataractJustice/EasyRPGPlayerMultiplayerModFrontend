import { getFriendLocation, getFriends } from "../api-players.js";

async function getFriendSuggestions() {
	const { friends } = await getFriends();
	return friends.map((friend) => ({
		kind: "user",
		value: String(friend.id),
		label: friend.name || String(friend.id),
		detail: String(friend.id),
		user: {
			id: String(friend.id),
			name: friend.name,
			accountType: friend.accountType,
		},
	}));
}

export const teleportCommand = {
	name: "tp",
	description: "Teleport to a friend.",
	usage: "/tp <player>",
	details: [
		"Choose a friend from the suggestions or enter their username or account ID.",
		"The friend must be online in the same game.",
	],
	autocomplete: {
		0: getFriendSuggestions,
	},
	async run(context, args) {
		if (args.length !== 1 || !args[0].trim()) {
			context.showMessage(`Usage: ${teleportCommand.usage}`);
			return;
		}

		let friends;
		try {
			({ friends } = await getFriends());
		} catch {
			context.showMessage("Could not load your friends. Please try again.");
			return;
		}

		const target = args[0];
		const byId = friends.find((friend) => String(friend.id) === target);
		const byName = friends.filter((friend) =>
			typeof friend.name === "string" && friend.name.toLowerCase() === target.toLowerCase()
		);
		const matches = byId ? [byId] : byName;
		if (matches.length === 0) {
			context.showMessage(`No friend named or identified by "${target}" was found.`);
			return;
		}
		if (matches.length > 1) {
			context.showMessage(`More than one friend is named "${target}". Use their account ID instead.`);
			return;
		}

		const player = context.getPlayer?.();
		if (typeof player?.teleportToLocation !== "function") {
			context.showMessage("Friend teleportation is unavailable right now.");
			return;
		}

		let location;
		try {
			location = await getFriendLocation(matches[0].id, window.gameId);
		} catch {
			context.showMessage("That friend is not currently reachable in this game.");
			return;
		}

		if (
			!Number.isSafeInteger(location?.mapId) || location.mapId <= 0 ||
			!Number.isSafeInteger(location?.x) || location.x < 0 || location.x > 511 ||
			!Number.isSafeInteger(location?.y) || location.y < 0 || location.y > 511
		) {
			context.showMessage("That friend's location is unavailable right now.");
			return;
		}
		if (!player.teleportToLocation(location.mapId, location.x, location.y)) {
			context.showMessage("Could not teleport to that friend.");
			return;
		}
		context.showMessage(`Teleporting to ${matches[0].name || matches[0].id}.`);
	},
};
