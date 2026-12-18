const FACINGS = {
	up: 0,
	right: 1,
	down: 2,
	left: 3,
};

export const lookCommand = {
	name: "look",
	description: "Make the player character face a direction.",
	usage: "/look <up|right|down|left>",
	details: [
		"Turns the character to face the given direction: up, right, down or left.",
	],
	autocomplete: {
		0: ["up", "right", "down", "left"],
	},
	run(context, args) {
		const facing = args.length === 1 ? FACINGS[args[0].toLowerCase()] : undefined;
		if (facing === undefined) {
			context.showMessage(`Usage: ${lookCommand.usage}`);
			return;
		}

		const player = context.getPlayer?.();
		if (!player || typeof player.setPlayerFacing !== "function") {
			context.showMessage("Player API is not ready yet.");
			return;
		}

		player.setPlayerFacing(facing);
	},
};
