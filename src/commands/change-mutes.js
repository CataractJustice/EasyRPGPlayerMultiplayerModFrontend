function getPlayerMethod(context, method) {
	const player = typeof context.getPlayer === "function" ? context.getPlayer() : null;
	return typeof player?.[method] === "function" ? player : null;
}

function parseId(value) {
	if (!/^\d+$/.test(value || "")) {
		return null;
	}
	const id = Number(value);
	return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function createMuteCommand({ name, label, muteMethod, usage }) {
	return {
		name,
		description: `Disable change logging for a ${label} on the current map.`,
		usage,
		details: [
			"The optional description is shown by the matching list command.",
			"Muting only applies to the current map.",
		],
		run(context, args) {
			const id = parseId(args[0]);
			if (args.length === 0 || id === null) {
				context.showMessage(`Usage: ${usage}`);
				return;
			}
			const player = getPlayerMethod(context, muteMethod);
			if (!player) {
				context.showMessage("Change-mute commands are unavailable right now.");
				return;
			}
			const description = args.slice(1).join(" ");
			if (!player[muteMethod](id, description)) {
				context.showMessage(`Could not mute ${label} #${id} on the current map.`);
				return;
			}
			const suffix = description ? ` Description: ${description}` : "";
			context.showMessage(`${label[0].toUpperCase()}${label.slice(1)} #${id} muted on the current map.${suffix}`);
		},
	};
}

function createMuteListCommand({ name, label, plural, listMethod, usage }) {
	return {
		name,
		description: `List muted ${plural} and their descriptions.`,
		usage,
		autocomplete: {
			0: ["all"],
		},
		run(context, args) {
			if (args.length > 1 || args.length === 1 && args[0].toLowerCase() !== "all") {
				context.showMessage(`Usage: ${usage}`);
				return;
			}
			const player = getPlayerMethod(context, listMethod);
			if (!player) {
				context.showMessage("Change-mute commands are unavailable right now.");
				return;
			}

			const allMaps = args.length === 1;
			let entries;
			try {
				const result = player[listMethod](allMaps);
				entries = typeof result === "string" ? JSON.parse(result) : result;
			} catch {
				context.showMessage(`Could not read the muted ${label} list.`);
				return;
			}
			if (!Array.isArray(entries)) {
				context.showMessage(`Could not read the muted ${label} list.`);
				return;
			}
			if (entries.length === 0) {
				context.showMessage(
					allMaps
						? `No ${plural} are muted on any map.`
						: `No ${plural} are muted on the current map.`
				);
				return;
			}

			context.showMessage(
				allMaps
					? `Muted ${plural} across all maps:`
					: `Muted ${plural} on the current map:`
			);
			for (const entry of entries) {
				const description = typeof entry.description === "string" && entry.description
					? entry.description
					: "(no description)";
				context.showMessage(`Map ${entry.mapId} - ${label} #${entry.id}: ${description}`);
			}
		},
	};
}

export const muteVariableCommand = createMuteCommand({
	name: "mute-var",
	label: "variable",
	muteMethod: "muteVariableForCurrentMap",
	usage: "/mute-var <variable-id> [description]",
});

export const muteSwitchCommand = createMuteCommand({
	name: "mute-switch",
	label: "switch",
	muteMethod: "muteSwitchForCurrentMap",
	usage: "/mute-switch <switch-id> [description]",
});

export const muteVariableListCommand = createMuteListCommand({
	name: "mute-var-list",
	label: "variable",
	plural: "variables",
	listMethod: "getMutedVariableList",
	usage: "/mute-var-list [all]",
});

export const muteSwitchListCommand = createMuteListCommand({
	name: "mute-switch-list",
	label: "switch",
	plural: "switches",
	listMethod: "getMutedSwitchList",
	usage: "/mute-switch-list [all]",
});
