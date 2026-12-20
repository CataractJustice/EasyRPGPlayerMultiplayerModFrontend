export const clearPathCommand = {
	name: "clearpath",
	description: "Hide the current teleport path.",
	usage: "/clearpath",
	details: [
		"Hides the path line and stops auto-exploration without changing teleport direction labels.",
	],
	run(context, args) {
		if (args.length > 0) {
			context.showMessage(`Usage: ${clearPathCommand.usage}`);
			return;
		}

		const player = context.getPlayer?.();
		if (typeof player?.clearTeleportPath !== "function") {
			context.showMessage("Teleport pathfinding is unavailable right now.");
			return;
		}

		player.clearTeleportPath();
		context.showMessage("Teleport path cleared.");
	},
};
