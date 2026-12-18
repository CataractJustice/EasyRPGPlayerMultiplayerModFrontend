const DEFAULT_DELAY_MS = 200;
const MIN_DELAY_MS = 100;
const MAX_DELAY_MS = 2000;
const DEFAULT_REPEAT_TIMES = 1;
const MIN_REPEAT_TIMES = 1;
const MAX_REPEAT_TIMES = 10;

export const spinCommand = {
	name: "spin",
	description: "Rotate the character 360 degrees.",
	usage: "/spin [left|right] [delay ms] [repeat times]",
	details: [
		"Rotates the character a full turn clockwise (right) or counterclockwise (left), ending facing the original direction.",
		"The direction is optional: if it is not specified, clockwise or counterclockwise is chosen randomly.",
		"The optional delay is the time in milliseconds between frames. It defaults to 200 and must be between 100 and 2000.",
		"The optional repeat count is how many full turns to spin. It defaults to 1 and must be between 1 and 10.",
	],
	autocomplete: {
		0: ["left", "right"],
	},
	run(context, args) {
		const first = args.length >= 1 ? args[0].toLowerCase() : null;
		const hasDirection = first === "left" || first === "right";
		const direction = hasDirection ? first : (Math.random() < 0.5 ? "left" : "right");
		const delayArgIndex = hasDirection ? 1 : 0;
		const delay = args.length > delayArgIndex ? Number(args[delayArgIndex]) : DEFAULT_DELAY_MS;
		const repeatArgIndex = delayArgIndex + 1;
		const parsedRepeat = args.length > repeatArgIndex ? Number(args[repeatArgIndex]) : DEFAULT_REPEAT_TIMES;
		const repeat = parsedRepeat;
		if (
			args.length > (hasDirection ? 3 : 2)
			|| !Number.isInteger(delay)
			|| !Number.isInteger(parsedRepeat)
		) {
			context.showMessage(`Usage: ${spinCommand.usage}`);
			return;
		}

		if (delay < MIN_DELAY_MS || delay > MAX_DELAY_MS) {
			context.showMessage(`Delay must be in range of ${MIN_DELAY_MS}-${MAX_DELAY_MS}ms.`);
			context.showMessage(`Usage: ${spinCommand.usage}`);
			return;
		}

		if (repeat < MIN_REPEAT_TIMES || repeat > MAX_REPEAT_TIMES) {
			context.showMessage(`Repeat count must be in range of ${MIN_REPEAT_TIMES}-${MAX_REPEAT_TIMES}.`);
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
		const frames = Array.from(
			{ length: 4 * repeat },
			(_, index) => ((startFacing + step * (index + 1)) % 4 + 4) % 4,
		);

		player.setPlayerFacing(frames[0]);
		for (let i = 1; i < frames.length; i++) {
			const facing = frames[i];
			setTimeout(() => player.setPlayerFacing(facing), delay * i);
		}
	},
};
