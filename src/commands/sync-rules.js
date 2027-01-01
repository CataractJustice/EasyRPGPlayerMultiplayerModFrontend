import { downloadBlob } from "../game-actions.js";
import { uploadServerSyncRules } from "../api-sync-rules.js";
import {
	applySyncRulesToPlayer,
	getCurrentGameId,
	loadSyncRules,
	MAX_MOVEMENT_EVENT_ID,
	MAX_SYNC_ID,
	normalizeSyncRules,
	saveSyncRules,
} from "../sync-rules.js";

function getPlayer(context) {
	return typeof context.getPlayer === "function" ? context.getPlayer() : null;
}

function parseId(value) {
	if (!/^\d+$/.test(value || "")) {
		return null;
	}
	const id = Number(value);
	return Number.isSafeInteger(id) && id > 0 && id <= MAX_SYNC_ID ? id : null;
}

function parseEventId(value) {
	if (!/^\d+$/.test(value || "")) {
		return null;
	}
	const id = Number(value);
	return Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

function parsePageId(value) {
	if (!/^\d+$/.test(value || "")) {
		return null;
	}
	const id = Number(value);
	return Number.isSafeInteger(id) && id <= 65535 ? id : null;
}

function createSyncCommand({ name, label, plural, key, usage }) {
	return {
		name,
		description: `Enable or disable synchronization for a ${label}.`,
		usage,
		details: [
			"Only explicitly enabled IDs are synchronized.",
			"Sync rules are saved separately for each game.",
		],
		autocomplete: {
			0: ["enable", "disable"],
		},
		run(context, args) {
			const [action, rawId] = args;
			const id = parseId(rawId);
			if (args.length !== 2 || !["enable", "disable"].includes(String(action).toLowerCase()) || id === null) {
				context.showMessage(`Usage: ${usage}`);
				return;
			}
			const gameId = getCurrentGameId(context);
			const player = getPlayer(context);
			if (!gameId || !player) {
				context.showMessage("Sync configuration is unavailable outside a running game.");
				return;
			}

			const rules = loadSyncRules(gameId);
			const playerSyncEnabled = player.getVariableSwitchSyncEnabled?.();
			if (typeof playerSyncEnabled === "boolean") {
				rules.syncEnabled = playerSyncEnabled;
			}
			const enabled = action.toLowerCase() === "enable";
			const ids = new Set(rules[key]);
			enabled ? ids.add(id) : ids.delete(id);
			rules[key] = [...ids];
			try {
				const normalized = saveSyncRules(gameId, rules);
				applySyncRulesToPlayer(player, normalized);
				saveSyncRules(gameId, normalized);
			} catch (error) {
				context.showMessage(error.message);
				return;
			}
			context.showMessage(`${label[0].toUpperCase()}${label.slice(1)} #${id} ${enabled ? "added to" : "removed from"} the ${plural} sync whitelist.`);
		},
	};
}

export const variableSyncCommand = createSyncCommand({
	name: "var-sync",
	label: "variable",
	plural: "variable",
	key: "variables",
	usage: "/var-sync <enable|disable> <var-id>",
});

export const switchSyncCommand = createSyncCommand({
	name: "switch-sync",
	label: "switch",
	plural: "switch",
	key: "switches",
	usage: "/switch-sync <enable|disable> <switch-id>",
});

export const eventLoggingCommand = {
	name: "event-logging",
	description: "Enable or disable event change logging on the current map.",
	usage: "/event-logging <enable|disable> <event-id>",
	details: [
		"Selects which event's page, facing, and position changes are logged.",
		"Event logging also requires Log variable and switch changes to be enabled.",
		"Event selections are saved per map in the current game's sync-rules configuration.",
	],
	autocomplete: {
		0: ["enable", "disable"],
	},
	run(context, args) {
		const [action, rawId] = args;
		const eventId = parseEventId(rawId);
		const mapId = Number(context.mapId);
		if (
			args.length !== 2 ||
			!["enable", "disable"].includes(String(action).toLowerCase()) ||
			eventId === null
		) {
			context.showMessage(`Usage: ${eventLoggingCommand.usage}`);
			return;
		}
		if (!Number.isSafeInteger(mapId) || mapId < 1 || mapId > 2147483647) {
			context.showMessage("Event logging requires a current map.");
			return;
		}
		const gameId = getCurrentGameId(context);
		const player = getPlayer(context);
		if (!gameId || !player) {
			context.showMessage("Event logging configuration is unavailable outside a running game.");
			return;
		}

		try {
			const rules = loadSyncRules(gameId);
			const eventMaps = new Map(rules.eventLogging.map((entry) => [
				entry.mapId,
				new Set(entry.eventIds),
			]));
			const eventIds = eventMaps.get(mapId) ?? new Set();
			const enabled = action.toLowerCase() === "enable";
			if (enabled) eventIds.add(eventId);
			else eventIds.delete(eventId);
			if (eventIds.size > 0) eventMaps.set(mapId, eventIds);
			else eventMaps.delete(mapId);
			rules.eventLogging = [...eventMaps]
				.map(([entryMapId, ids]) => ({ mapId: entryMapId, eventIds: [...ids] }));

			const normalized = saveSyncRules(gameId, rules);
			applySyncRulesToPlayer(player, normalized);
			saveSyncRules(gameId, normalized);
			context.showMessage(
				`Event #${eventId} on map #${mapId} ${enabled ? "added to" : "removed from"} event logging.`
			);
		} catch (error) {
			context.showMessage(error.message);
		}
	},
};

export const eventPageSyncCommand = {
	name: "event-page-sync",
	description: "Enable or disable event page synchronization on the current map.",
	usage: "/event-page-sync enable <event-id> <page-id>... | /event-page-sync disable <event-id> [page-id...]",
	details: [
		"Enable requires a list of allowed page IDs for the event.",
		"Page 0 means the event has no active page. Page IDs must be between 0 and 65535.",
		"Disable with no page IDs removes all page sync for the event; with page IDs, it removes only those pages.",
		"Event page sync uses the Variable and switch synchronization setting.",
		"Allowed pages are saved per event and map in the current game's sync-rules configuration.",
	],
	autocomplete: {
		0: ["enable", "disable"],
	},
	run(context, args) {
		const [action, rawId, ...rawPageIds] = args;
		const normalizedAction = String(action).toLowerCase();
		const eventId = parseId(rawId);
		const pageIds = rawPageIds.map(parsePageId);
		const mapId = Number(context.mapId);
		if (
			args.length < 2 ||
			!["enable", "disable"].includes(normalizedAction) ||
			eventId === null ||
			pageIds.some((pageId) => pageId === null) ||
			(normalizedAction === "enable" && pageIds.length === 0)
		) {
			context.showMessage(`Usage: ${eventPageSyncCommand.usage}`);
			return;
		}
		if (!Number.isSafeInteger(mapId) || mapId < 1 || mapId > 2147483647) {
			context.showMessage("Event page sync requires a current map.");
			return;
		}
		const gameId = getCurrentGameId(context);
		const player = getPlayer(context);
		if (!gameId || !player) {
			context.showMessage("Event page sync configuration is unavailable outside a running game.");
			return;
		}

		try {
			const rules = loadSyncRules(gameId);
			const eventMaps = new Map(rules.eventPageSync.map((entry) => [
				entry.mapId,
				new Map(entry.events.map((event) => [event.eventId, new Set(event.pageIds)])),
			]));
			const events = eventMaps.get(mapId) ?? new Map();
			const allowedPages = events.get(eventId) ?? new Set();
			const enabled = normalizedAction === "enable";
			if (enabled) {
				for (const pageId of pageIds) allowedPages.add(pageId);
				events.set(eventId, allowedPages);
			} else if (pageIds.length === 0) {
				events.delete(eventId);
			} else {
				for (const pageId of pageIds) allowedPages.delete(pageId);
				if (allowedPages.size === 0) events.delete(eventId);
				else events.set(eventId, allowedPages);
			}
			if (events.size > 0) eventMaps.set(mapId, events);
			else eventMaps.delete(mapId);
			rules.eventPageSync = [...eventMaps]
				.map(([entryMapId, mapEvents]) => ({
					mapId: entryMapId,
					events: [...mapEvents].map(([entryEventId, ids]) => ({
						eventId: entryEventId,
						pageIds: [...ids],
					})),
				}));

			const normalized = saveSyncRules(gameId, rules);
			applySyncRulesToPlayer(player, normalized);
			saveSyncRules(gameId, normalized);
			if (enabled) {
				context.showMessage(
					`Event #${eventId} on map #${mapId} now syncs allowed pages: ${[...new Set(pageIds)].join(", ")}.`
				);
			} else {
				context.showMessage(pageIds.length === 0
					? `All event page sync disabled for event #${eventId} on map #${mapId}.`
					: `Allowed pages ${[...new Set(pageIds)].join(", ")} removed for event #${eventId} on map #${mapId}.`);
			}
		} catch (error) {
			context.showMessage(error.message);
		}
	},
};

export const eventMovementBlacklistCommand = {
	name: "event-movement-blacklist",
	description: "Add or remove an event from the current map's movement-sync blacklist.",
	usage: "/event-movement-blacklist <add|remove> <event-id>",
	details: [
		"Blacklisted events keep moving locally and do not synchronize their movement.",
		"Event IDs are map-local; entries are saved per map in this game's sync-rules configuration.",
	],
	autocomplete: {
		0: ["add", "remove"],
	},
	run(context, args) {
		const [action, rawId] = args;
		const eventId = /^\d+$/.test(rawId || "") ? Number(rawId) : null;
		const mapId = Number(context.mapId);
		if (
			args.length !== 2 ||
			!["add", "remove"].includes(String(action).toLowerCase()) ||
			!Number.isSafeInteger(eventId) || eventId < 1 || eventId > MAX_MOVEMENT_EVENT_ID
		) {
			context.showMessage(`Usage: ${eventMovementBlacklistCommand.usage}`);
			return;
		}
		if (!Number.isSafeInteger(mapId) || mapId < 1 || mapId > 2147483647) {
			context.showMessage("Event movement blacklist requires a current map.");
			return;
		}
		const gameId = getCurrentGameId(context);
		const player = getPlayer(context);
		if (!gameId || !player) {
			context.showMessage("Event movement blacklist is unavailable outside a running game.");
			return;
		}

		try {
			const rules = loadSyncRules(gameId);
			const eventMaps = new Map(rules.eventMovementBlacklist.map((entry) => [
				entry.mapId,
				new Set(entry.eventIds),
			]));
			const eventIds = eventMaps.get(mapId) ?? new Set();
			const added = String(action).toLowerCase() === "add";
			if (added) eventIds.add(eventId);
			else eventIds.delete(eventId);
			if (eventIds.size > 0) eventMaps.set(mapId, eventIds);
			else eventMaps.delete(mapId);
			rules.eventMovementBlacklist = [...eventMaps]
				.map(([entryMapId, ids]) => ({ mapId: entryMapId, eventIds: [...ids] }));

			const normalized = saveSyncRules(gameId, rules);
			applySyncRulesToPlayer(player, normalized);
			saveSyncRules(gameId, normalized);
			context.showMessage(
				`Event #${eventId} on map #${mapId} ${added ? "added to" : "removed from"} the movement-sync blacklist.`
			);
		} catch (error) {
			context.showMessage(error.message);
		}
	},
};

export const exportSyncRulesCommand = {
	name: "export-sync-rules",
	description: "Download the current game's variable and switch sync rules as JSON.",
	usage: "/export-sync-rules",
	run(context, args) {
		if (args.length !== 0) {
			context.showMessage(`Usage: ${exportSyncRulesCommand.usage}`);
			return;
		}
		const gameId = getCurrentGameId(context);
		const player = getPlayer(context);
		if (!gameId || !player || typeof player.getVariableSwitchSyncEnabled !== "function") {
			context.showMessage("Sync configuration is unavailable outside a running game.");
			return;
		}

		try {
			const rules = loadSyncRules(gameId);
			rules.syncEnabled = player.getVariableSwitchSyncEnabled();
			rules.gameId = gameId;
			saveSyncRules(gameId, rules);
			const blob = new Blob([`${JSON.stringify(rules, null, 2)}\n`], { type: "application/json" });
			const filename = `${gameId.replace(/[^a-z0-9._-]+/gi, "-")}-sync-rules.json`;
			downloadBlob(blob, filename);
			context.showMessage(`Exported sync rules for ${gameId}.`);
		} catch (error) {
			context.showMessage(`Could not export sync rules: ${error.message}`);
		}
	},
};

export const uploadSyncRulesCommand = {
	name: "upload-sync-rules",
	description: "Upload this game's sync rules to the server as its default configuration.",
	usage: "/upload-sync-rules",
	details: ["Moderator or admin permission is required.", "The server refreshes rules for players currently in this game."],
	async run(context, args) {
		if (args.length !== 0) {
			context.showMessage(`Usage: ${uploadSyncRulesCommand.usage}`);
			return;
		}
		const role = globalThis.window?.EasyRPGMultiplayer?.getRole?.() ?? 0;
		if (role < 1) {
			context.showMessage("Moderator or admin permission is required to upload sync rules.");
			return;
		}
		const gameId = getCurrentGameId(context);
		const player = getPlayer(context);
		if (!gameId || !player || typeof player.getVariableSwitchSyncEnabled !== "function") {
			context.showMessage("Sync configuration is unavailable outside a running game.");
			return;
		}

		try {
			const rules = loadSyncRules(gameId);
			rules.syncEnabled = player.getVariableSwitchSyncEnabled();
			const saved = saveSyncRules(gameId, rules);
			await uploadServerSyncRules(gameId, saved);
			context.showMessage(`Uploaded sync rules for ${gameId}; players in this game are being refreshed.`);
		} catch (error) {
			context.showMessage(`Could not upload sync rules: ${error.message}`);
		}
	},
};

function element(tag, text = "") {
	const node = document.createElement(tag);
	if (text) node.textContent = text;
	return node;
}

export const importSyncRulesCommand = {
	name: "import-sync-rules",
	description: "Open a dialog to import sync rules for the current game.",
	usage: "/import-sync-rules",
	run(context, args) {
		if (args.length !== 0) {
			context.showMessage(`Usage: ${importSyncRulesCommand.usage}`);
			return;
		}
		const gameId = getCurrentGameId(context);
		if (!gameId || !getPlayer(context)) {
			context.showMessage("Sync configuration is unavailable outside a running game.");
			return;
		}

		const dialog = element("dialog");
		dialog.className = "sync-rules-import-dialog";
		const title = element("h2", "Import sync rules");
		const explanation = element("p", `Choose a JSON sync-rules file to apply to ${gameId}.`);
		const fileInput = element("input");
		fileInput.type = "file";
		fileInput.accept = ".json,application/json";
		const status = element("p");
		status.setAttribute("role", "status");
		const actions = element("div");
		const cancel = element("button", "Cancel");
		cancel.type = "button";
		cancel.addEventListener("click", () => dialog.close());
		const importButton = element("button", "Import");
		importButton.type = "button";
		importButton.addEventListener("click", async () => {
			const file = fileInput.files?.[0];
			if (!file) {
				status.textContent = "Choose a JSON file first.";
				return;
			}
			importButton.disabled = true;
			status.textContent = "Importing...";
			try {
				const parsed = JSON.parse(await file.text());
				const rules = normalizeSyncRules(parsed, gameId);
				const player = getPlayer(context);
				if (!player) {
					throw new Error("The game player is not ready.");
				}
				const previousRules = loadSyncRules(gameId);
				const previousSyncEnabled = player.getVariableSwitchSyncEnabled?.();
				if (typeof previousSyncEnabled === "boolean") {
					previousRules.syncEnabled = previousSyncEnabled;
				}
				const saved = saveSyncRules(gameId, rules);
				try {
					applySyncRulesToPlayer(player, saved, { setEnabled: true });
				} catch (error) {
					saveSyncRules(gameId, previousRules);
					applySyncRulesToPlayer(player, previousRules, { setEnabled: true });
					throw error;
				}
				context.showMessage(`Imported sync rules for ${gameId}.`);
				dialog.close();
			} catch (error) {
				status.textContent = `Import failed: ${error.message}`;
				importButton.disabled = false;
			}
		});
		actions.append(cancel, importButton);
		dialog.append(title, explanation, fileInput, status, actions);
		dialog.addEventListener("close", () => dialog.remove(), { once: true });
		document.body.append(dialog);
		dialog.showModal();
	},
};
