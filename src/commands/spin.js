const DEFAULT_DELAY_MS = 200;

export const spinCommand = {
	name: "spin",
	description: "Rotate the character 360 degrees.",
	usage: "/spin <right|left> [delay ms]",
	details: [
		"Rotates the character a full turn clockwise (right) or counterclockwise (left), ending facing the original direction.",
		"The optional delay is the time in milliseconds between frames and defaults to 200.",
	],
	run(context, args) {
		const direction = args.length >= 1 ? args[0].toLowerCase() : null;
		const delay = args.length === 2 ? Number(args[1]) : DEFAULT_DELAY_MS;
		if (
			args.length < 1
			|| args.length > 2
			|| (direction !== "right" && direction !== "left")
			|| !Number.isInteger(delay)
			|| delay < 0
		) {
			context.showMessage(`Usage: ${spinCommand.usage}`);
			return;
		}

		const player = context.getPlayer?.();
		if (
			!player
			|| typeof player.setPlayerFacing !== "function"
			|| typeof player.getPlayerFacing !== "function"
		) {
			context.showMessage("Player API is not ready yet.");
			return;
		}

		const start = player.getPlayerFacing();
		if (typeof start !== "number" || !Number.isFinite(start)) {
			context.showMessage("Player API is not ready yet.");
			return;
		}

		const startFacing = ((Math.trunc(start) % 4) + 4) % 4;
		const step = direction === "right" ? 1 : -1;
		const frames = [1, 2, 3, 4].map((index) => ((startFacing + step * index) % 4 + 4) % 4);

		player.setPlayerFacing(frames[0]);
		for (let i = 1; i < frames.length; i++) {
			const facing = frames[i];
			setTimeout(() => player.setPlayerFacing(facing), delay * i);
		}
	},
};
