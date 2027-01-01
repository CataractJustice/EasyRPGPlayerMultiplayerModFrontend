import { loadItem, saveItem } from "./storage.js";

export const MAX_SYNC_ID = 10000;
export const SYNC_RULES_VERSION = 1;
const MAX_CONFIG_ID = 2147483647;
export const MAX_MOVEMENT_EVENT_ID = 65535;

function storageKey(gameId) {
	return `easyrpg-sync-rules:${encodeURIComponent(gameId)}`;
}

function normalizeIds(value, field) {
	if (!Array.isArray(value)) {
		throw new Error(`${field} must be an array.`);
	}
	const ids = new Set();
	for (const id of value) {
		if (!Number.isSafeInteger(id) || id < 1 || id > MAX_SYNC_ID) {
			throw new Error(`${field} contains an invalid ID (valid range: 1-${MAX_SYNC_ID}).`);
		}
		ids.add(id);
	}
	return [...ids].sort((a, b) => a - b);
}

function normalizeMuted(value, field) {
	if (!Array.isArray(value)) {
		throw new Error(`${field} must be an array.`);
	}
	const entries = new Map();
	for (const entry of value) {
		if (
			!entry || typeof entry !== "object" ||
			!Number.isSafeInteger(entry.id) || entry.id < 1 || entry.id > MAX_SYNC_ID ||
			typeof entry.description !== "string" || entry.description.length > 512
		) {
			throw new Error(`${field} contains an invalid entry.`);
		}
		entries.set(entry.id, { id: entry.id, description: entry.description });
	}
	return [...entries.values()].sort((a, b) => a.id - b.id);
}

function normalizeEventMapIds(value, field, maxId) {
	if (value === undefined) {
		return [];
	}
	if (!Array.isArray(value)) {
		throw new Error(`${field} must be an array.`);
	}
	const maps = new Map();
	for (const entry of value) {
		if (!entry || !Number.isSafeInteger(entry.mapId) || entry.mapId < 1 ||
			entry.mapId > MAX_CONFIG_ID || !Array.isArray(entry.eventIds)) {
			throw new Error(`${field} contains an invalid map entry.`);
		}
		const ids = maps.get(entry.mapId) ?? new Set();
		for (const id of entry.eventIds) {
			if (!Number.isSafeInteger(id) || id < 1 || id > maxId) {
				throw new Error(`${field} contains an invalid event ID.`);
			}
			ids.add(id);
		}
		maps.set(entry.mapId, ids);
	}
	return [...maps]
		.filter(([, ids]) => ids.size > 0)
		.sort(([a], [b]) => a - b)
		.map(([mapId, ids]) => ({ mapId, eventIds: [...ids].sort((a, b) => a - b) }));
}

function normalizeEventPageSync(value, field) {
	if (value === undefined) {
		return [];
	}
	if (!Array.isArray(value)) {
		throw new Error(`${field} must be an array.`);
	}
	const maps = new Map();
	for (const entry of value) {
		if (!entry || !Number.isSafeInteger(entry.mapId) || entry.mapId < 1 ||
			entry.mapId > MAX_CONFIG_ID) {
			throw new Error(`${field} contains an invalid map entry.`);
		}
		if (entry.events === undefined && Array.isArray(entry.eventIds)) {
			for (const eventId of entry.eventIds) {
				if (!Number.isSafeInteger(eventId) || eventId < 1 || eventId > MAX_SYNC_ID) {
					throw new Error(`${field} contains an invalid event ID.`);
				}
			}
			continue;
		}
		if (!Array.isArray(entry.events)) {
			throw new Error(`${field} contains an invalid map entry.`);
		}

		const events = maps.get(entry.mapId) ?? new Map();
		for (const event of entry.events) {
			if (!event || !Number.isSafeInteger(event.eventId) ||
				event.eventId < 1 || event.eventId > MAX_SYNC_ID ||
				!Array.isArray(event.pageIds)) {
				throw new Error(`${field} contains an invalid event entry.`);
			}
			const pageIds = events.get(event.eventId) ?? new Set();
			for (const pageId of event.pageIds) {
				if (!Number.isSafeInteger(pageId) || pageId < 0 || pageId > 65535) {
					throw new Error(`${field} contains an invalid page ID.`);
				}
				pageIds.add(pageId);
			}
			if (pageIds.size > 0) {
				events.set(event.eventId, pageIds);
			}
		}
		if (events.size > 0) {
			maps.set(entry.mapId, events);
		}
	}
	return [...maps]
		.sort(([a], [b]) => a - b)
		.map(([mapId, events]) => ({
			mapId,
			events: [...events]
				.sort(([a], [b]) => a - b)
				.map(([eventId, pageIds]) => ({
					eventId,
					pageIds: [...pageIds].sort((a, b) => a - b),
				})),
		}));
}

export function normalizeSyncRules(value, gameId) {
	if (!value || typeof value !== "object" || value.version !== SYNC_RULES_VERSION) {
		throw new Error(`Unsupported sync rules file (expected version ${SYNC_RULES_VERSION}).`);
	}
	if (typeof value.syncEnabled !== "boolean") {
		throw new Error("syncEnabled must be a boolean.");
	}
	return {
		version: SYNC_RULES_VERSION,
		gameId,
		syncEnabled: value.syncEnabled,
		variables: normalizeIds(value.variables, "variables"),
		switches: normalizeIds(value.switches, "switches"),
		mutedVariables: normalizeMuted(value.mutedVariables, "mutedVariables"),
		mutedSwitches: normalizeMuted(value.mutedSwitches, "mutedSwitches"),
		eventLogging: normalizeEventMapIds(value.eventLogging, "eventLogging", MAX_CONFIG_ID),
		eventPageSync: normalizeEventPageSync(value.eventPageSync, "eventPageSync"),
		eventMovementBlacklist: normalizeEventMapIds(
			value.eventMovementBlacklist,
			"eventMovementBlacklist",
			MAX_MOVEMENT_EVENT_ID
		),
	};
}

export function defaultSyncRules(gameId, syncEnabled = true) {
	return {
		version: SYNC_RULES_VERSION,
		gameId,
		syncEnabled,
		variables: [],
		switches: [],
		mutedVariables: [],
		mutedSwitches: [],
		eventLogging: [],
		eventPageSync: [],
		eventMovementBlacklist: [],
	};
}

export function loadSyncRules(gameId) {
	const stored = loadItem(storageKey(gameId));
	if (!stored) {
		return defaultSyncRules(gameId);
	}
	try {
		return normalizeSyncRules(JSON.parse(stored), gameId);
	} catch (error) {
		console.warn(`Ignoring invalid sync rules for game "${gameId}":`, error);
		return defaultSyncRules(gameId);
	}
}

export function saveSyncRules(gameId, rules) {
	const normalized = normalizeSyncRules(rules, gameId);
	if (!saveItem(storageKey(gameId), JSON.stringify(normalized))) {
		throw new Error("Could not save sync rules in browser storage.");
	}
	return normalized;
}

export function applySyncRulesToPlayer(player, rules, { setEnabled = false } = {}) {
	const methods = [
		["setEventMovementSyncBlacklist", JSON.stringify(rules.eventMovementBlacklist)],
		["setVariableSyncWhitelist", JSON.stringify(rules.variables)],
		["setSwitchSyncWhitelist", JSON.stringify(rules.switches)],
		["setMutedVariables", JSON.stringify(rules.mutedVariables)],
		["setMutedSwitches", JSON.stringify(rules.mutedSwitches)],
		["setEventLoggingConfiguration", JSON.stringify(rules.eventLogging)],
		["setEventPageSyncConfiguration", JSON.stringify(rules.eventPageSync)],
	];
	for (const [method, value] of methods) {
		if (typeof player?.[method] !== "function" || !player[method](value)) {
			throw new Error("The player could not apply the sync configuration.");
		}
	}
	const wasEnabled = player.getVariableSwitchSyncEnabled?.();
	let enabledChanged = false;
	if (setEnabled && wasEnabled !== rules.syncEnabled) {
		if (typeof player.setVariableSwitchSyncEnabled !== "function") {
			throw new Error("The player cannot change the variable/switch sync setting.");
		}
		player.setVariableSwitchSyncEnabled(rules.syncEnabled);
		enabledChanged = true;
	}
	if (typeof player?.getVariableSwitchSyncEnabled !== "function") {
		throw new Error("The player does not expose variable/switch sync settings.");
	}
	rules.syncEnabled = player.getVariableSwitchSyncEnabled();
	if (rules.syncEnabled && !enabledChanged) {
		player.sendInitialVariableSwitchSync?.();
	}
	return rules;
}

export function getCurrentGameId(context) {
	const id = context?.gameId ?? globalThis.window?.gameId;
	return typeof id === "string" && id.trim() ? id : null;
}
