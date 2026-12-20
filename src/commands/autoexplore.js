export const autoExploreCommand = {
	name: "autoexplore",
	description: "Automatically explore reachable teleport destinations.",
	usage: "/autoexplore",
	details: [
		"Walks to random reachable teleport destinations and continues after changing maps.",
		"Any game input stops auto-exploring. Use /clearpath to stop and hide the path.",
	],
	run(context, args) {
		if (args.length > 0) {
			context.showMessage(`Usage: ${autoExploreCommand.usage}`);
			return;
		}

		const player = context.getPlayer?.();
		if (typeof player?.startTeleportAutoExplore !== "function") {
			context.showMessage("Auto-exploration is unavailable right now.");
			return;
		}

		const result = player.startTeleportAutoExplore();
		if (result === "ok") {
			context.showMessage("Auto-exploring reachable teleport destinations.");
		} else if (result === "no_targets") {
			context.showMessage("There are no teleport destinations to explore on this map.");
		} else if (result === "unreachable") {
			context.showMessage("There are no reachable teleport destinations on this map.");
		} else {
			context.showMessage("Could not start auto-exploration. Please try again.");
		}
	},
};
