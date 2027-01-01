import {
	applySyncRulesToPlayer,
	getCurrentGameId,
	loadSyncRules,
	MAX_SYNC_ID,
	saveSyncRules,
} from "../sync-rules.js";

function parseId(value) {
	if (!/^\d+$/.test(value || "")) {
		return null;
	}
	const id = Number(value);
	return Number.isSafeInteger(id) && id > 0 && id <= MAX_SYNC_ID ? id : null;
}

function createMuteCommand({ name, label, usage }) {
	return {
		name,
		description: `Disable change logging for a ${label} for this game session.`,
		usage,
		details: [
			"The optional description is shown by the matching list command.",
			"Muting applies everywhere in the game for this session.",
		],
		run(context, args) {
			const id = parseId(args[0]);
			if (args.length === 0 || id === null) {
				context.showMessage(`Usage: ${usage}`);
				return;
			}
			const gameId = getCurrentGameId(context);
			const player = typeof context.getPlayer === "function" ? context.getPlayer() : null;
			if (!gameId || !player || typeof player.setMutedVariables !== "function" ||
				typeof player.setMutedSwitches !== "function") {
				context.showMessage("Change-mute commands are unavailable right now.");
				return;
			}
			const description = args.slice(1).join(" ");
			try {
				const rules = loadSyncRules(gameId);
				const playerSyncEnabled = player.getVariableSwitchSyncEnabled?.();
				if (typeof playerSyncEnabled === "boolean") {
					rules.syncEnabled = playerSyncEnabled;
				}
				const listKey = label === "variable" ? "mutedVariables" : "mutedSwitches";
				rules[listKey] = [
					...rules[listKey].filter((entry) => entry.id !== id),
					{ id, description },
				];
				const normalized = saveSyncRules(gameId, rules);
				applySyncRulesToPlayer(player, normalized);
				saveSyncRules(gameId, normalized);
			} catch (error) {
				context.showMessage(error.message);
				return;
			}
			const suffix = description ? ` Description: ${description}` : "";
			context.showMessage(`${label[0].toUpperCase()}${label.slice(1)} #${id} muted for this game session.${suffix}`);
		},
	};
}

function createMuteListCommand({ name, label, plural, usage }) {
	return {
		name,
		description: `List muted ${plural} and their descriptions.`,
		usage,
		run(context, args) {
			if (args.length !== 0) {
				context.showMessage(`Usage: ${usage}`);
				return;
			}
			const gameId = getCurrentGameId(context);
			if (!gameId) {
				context.showMessage("Mute lists are unavailable outside a game.");
				return;
			}

			const rules = loadSyncRules(gameId);
			const entries = rules[label === "variable" ? "mutedVariables" : "mutedSwitches"];
			if (entries.length === 0) {
				context.showMessage(`No ${plural} are muted.`);
				return;
			}

			context.showMessage(`Muted ${plural}:`);
			for (const entry of entries) {
				const description = typeof entry.description === "string" && entry.description
					? entry.description
					: "(no description)";
				context.showMessage(`${label[0].toUpperCase()}${label.slice(1)} #${entry.id}: ${description}`);
			}
		},
	};
}

export const muteVariableCommand = createMuteCommand({
	name: "mute-var",
	label: "variable",
	usage: "/mute-var <variable-id> [description]",
});

export const muteSwitchCommand = createMuteCommand({
	name: "mute-switch",
	label: "switch",
	usage: "/mute-switch <switch-id> [description]",
});

export const muteVariableListCommand = createMuteListCommand({
	name: "mute-var-list",
	label: "variable",
	plural: "variables",
	usage: "/mute-var-list",
});

export const muteSwitchListCommand = createMuteListCommand({
	name: "mute-switch-list",
	label: "switch",
	plural: "switches",
	usage: "/mute-switch-list",
});
