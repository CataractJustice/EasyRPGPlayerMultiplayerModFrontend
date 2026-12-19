function getPathTargets(player) {
	if (typeof player?.getTeleportPathTargets !== "function") {
		throw new Error("Teleport path targets are unavailable.");
	}

	const targets = JSON.parse(player.getTeleportPathTargets());
	if (!Array.isArray(targets)) {
		throw new Error("Invalid teleport path target list.");
	}
	return targets
		.filter((target) =>
			target && Number.isSafeInteger(target.id) && target.id > 0 &&
			typeof target.mapName === "string" && target.mapName.length > 0 &&
			Number.isSafeInteger(target.x) && target.x >= 0 &&
			Number.isSafeInteger(target.y) && target.y >= 0
		)
		.map((target) => {
			const pathTarget = {
				id: String(target.id),
				mapName: target.mapName,
				x: target.x,
				y: target.y,
			};
			return {
				value: pathTarget.id,
				label: pathTarget.mapName,
				detail: `Event ${pathTarget.id} · X: ${pathTarget.x} · Y: ${pathTarget.y}`,
				pathTarget,
			};
		});
}

export const pathCommand = {
	name: "path",
	description: "Show a path to a teleport location.",
	usage: "/path <event id>",
	details: [
		"Choose a location from the event ID suggestions.",
		"Only locations with a visible teleport direction label can be selected.",
	],
	autocomplete: {
		0: ({ getPlayer }) => getPathTargets(getPlayer()),
	},
	run(context, args) {
		if (args.length !== 1 || !/^[1-9]\d*$/.test(args[0]) || !Number.isSafeInteger(Number(args[0]))) {
			context.showMessage(`Usage: ${pathCommand.usage}`);
			return;
		}

		const player = context.getPlayer?.();
		if (typeof player?.setTeleportPathTarget !== "function") {
			context.showMessage("Teleport pathfinding is unavailable right now.");
			return;
		}

		const result = player.setTeleportPathTarget(Number(args[0]));
		if (result === "ok") {
			context.showMessage(`Showing path to event ${args[0]}.`);
		} else if (result === "unreachable") {
			context.showMessage(`No path found to event ${args[0]}.`);
		} else if (result === "not_found") {
			context.showMessage(`Event ${args[0]} does not have a visible teleport direction label.`);
		} else {
			context.showMessage("Could not set the teleport path. Please try again.");
		}
	},
};
