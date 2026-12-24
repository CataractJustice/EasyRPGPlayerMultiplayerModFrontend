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

const isTile = (value) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value));

export const pathCommand = {
	name: "path",
	description: "Show a path to a teleport location or a tile.",
	usage: "/path <event id> [auto] | /path <x> <y> [auto]",
	details: [
		"Choose a location from the event ID suggestions.",
		"Choose an active teleport event on the current map.",
		"Or give tile coordinates (X and Y, as in Map and tile info) to get a path to any tile.",
		"Add auto to walk the path automatically; any input stops auto-walking.",
	],
	autocomplete: {
		0: ({ getPlayer }) => getPathTargets(getPlayer()),
		1: () => [{
			value: "auto",
			label: "auto",
			detail: "Walk automatically; stop with any input.",
		}],
	},
	run(context, args) {
		const autoWalk = args[args.length - 1] === "auto";
		const values = autoWalk ? args.slice(0, -1) : args;
		const byEvent = values.length === 1 && /^[1-9]\d*$/.test(values[0]) && Number.isSafeInteger(Number(values[0]));
		const byTile = values.length === 2 && isTile(values[0]) && isTile(values[1]);
		if (!byEvent && !byTile) {
			context.showMessage(`Usage: ${pathCommand.usage}`);
			return;
		}

		const player = context.getPlayer?.();
		const setTarget = byTile ? player?.setTeleportPathTile : player?.setTeleportPathTarget;
		if (typeof setTarget !== "function") {
			context.showMessage("Teleport pathfinding is unavailable right now.");
			return;
		}

		const target = byTile ? `X: ${values[0]}, Y: ${values[1]}` : `event ${values[0]}`;
		const result = byTile
			? player.setTeleportPathTile(Number(values[0]), Number(values[1]), autoWalk)
			: player.setTeleportPathTarget(Number(values[0]), autoWalk);
		if (result === "ok") {
			context.showMessage(autoWalk
				? `Auto-walking to ${target}.`
				: `Showing path to ${target}.`);
		} else if (result === "waiting") {
			context.showMessage(byTile
				? `Unreachable path to ${target} for now; ${autoWalk ? "auto-walking will begin" : "the path will appear"} once reachable.`
				: autoWalk
					? `Target ${target} selected; auto-walking will begin once reachable.`
					: `Target ${target} selected; the path will appear once reachable.`);
		} else if (result === "blocked") {
			context.showMessage(`Unreachable path: ${target} can't be walked on.`);
		} else if (result === "unreachable") {
			context.showMessage(`No path found to ${target}.`);
		} else if (result === "not_found") {
			context.showMessage(byTile
				? `${target} is outside this map.`
				: `Event ${values[0]} is not an active teleport event on this map.`);
		} else {
			context.showMessage("Could not set the teleport path. Please try again.");
		}
	},
};
