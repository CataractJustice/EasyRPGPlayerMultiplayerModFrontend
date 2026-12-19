import assert from "node:assert/strict";
import test from "node:test";
import { clearPathCommand } from "../src/commands/clearpath.js";
import { pathCommand } from "../src/commands/path.js";

test("path autocomplete only offers valid event IDs from the player", () => {
	const suggestions = pathCommand.autocomplete[0]({
		getPlayer: () => ({
			getTeleportPathTargets: () => JSON.stringify([
				{ id: 12, mapName: "Town", x: 3, y: 7 },
				{ id: 0, mapName: "Invalid", x: 0, y: 0 },
				{ id: 14, mapName: "Forest", x: 0, y: 2 },
				{ id: 15, mapName: "", x: 0, y: 0 },
			]),
		}),
	});

	assert.deepEqual(suggestions.map((suggestion) => suggestion.value), ["12", "14"]);
	assert.equal(suggestions[0].label, "Town");
	assert.equal(suggestions[0].detail, "Event 12 · X: 3 · Y: 7");
	assert.deepEqual(suggestions[0].pathTarget, {
		id: "12",
		mapName: "Town",
		x: 3,
		y: 7,
	});
});

test("path command validates its event ID and reports player path results", () => {
	const messages = [];
	let selectedEvent = null;
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({
			setTeleportPathTarget: (eventId) => {
				selectedEvent = eventId;
				return "ok";
			},
		}),
	};

	pathCommand.run(context, ["0"]);
	assert.match(messages.pop(), /^Usage:/);

	pathCommand.run(context, ["12"]);
	assert.equal(selectedEvent, 12);
	assert.equal(messages.pop(), "Showing path to event 12.");

	context.getPlayer = () => ({ setTeleportPathTarget: () => "unreachable" });
	pathCommand.run(context, ["14"]);
	assert.equal(messages.pop(), "No path found to event 14.");
});

test("clearpath rejects arguments and clears the selected path", () => {
	const messages = [];
	let cleared = false;
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({
			clearTeleportPath: () => {
				cleared = true;
			},
		}),
	};

	clearPathCommand.run(context, ["unexpected"]);
	assert.match(messages.pop(), /^Usage:/);
	assert.equal(cleared, false);

	clearPathCommand.run(context, []);
	assert.equal(cleared, true);
	assert.equal(messages.pop(), "Teleport path cleared.");
});
