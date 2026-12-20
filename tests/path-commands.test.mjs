import assert from "node:assert/strict";
import test from "node:test";
import { autoExploreCommand } from "../src/commands/autoexplore.js";
import { clearPathCommand } from "../src/commands/clearpath.js";
import { handleChatCommand } from "../src/commands/index.js";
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

	assert.deepEqual(pathCommand.autocomplete[1]({}), [{
		value: "auto",
		label: "auto",
		detail: "Walk automatically; stop with any input.",
	}]);
});

test("path command validates its event ID and reports player path results", () => {
	const messages = [];
	let selectedEvent = null;
	let selectedAutoWalk = null;
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({
			setTeleportPathTarget: (eventId, autoWalk) => {
				selectedEvent = eventId;
				selectedAutoWalk = autoWalk;
				return "ok";
			},
		}),
	};

	pathCommand.run(context, ["0"]);
	assert.match(messages.pop(), /^Usage:/);
	pathCommand.run(context, ["12", "invalid"]);
	assert.match(messages.pop(), /^Usage:/);

	pathCommand.run(context, ["12"]);
	assert.equal(selectedEvent, 12);
	assert.equal(selectedAutoWalk, false);
	assert.equal(messages.pop(), "Showing path to event 12.");

	pathCommand.run(context, ["13", "auto"]);
	assert.equal(selectedEvent, 13);
	assert.equal(selectedAutoWalk, true);
	assert.equal(messages.pop(), "Auto-walking to event 13.");

	context.getPlayer = () => ({ setTeleportPathTarget: () => "waiting" });
	pathCommand.run(context, ["14"]);
	assert.equal(messages.pop(), "Target event 14 selected; the path will appear once reachable.");

	pathCommand.run(context, ["14", "auto"]);
	assert.equal(messages.pop(), "Target event 14 selected; auto-walking will begin once reachable.");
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

test("autoexplore validates arguments and reports player start results", () => {
	const messages = [];
	let started = false;
	const context = {
		showMessage: (message) => messages.push(message),
		getPlayer: () => ({
			startTeleportAutoExplore: () => {
				started = true;
				return "ok";
			},
		}),
	};

	autoExploreCommand.run(context, ["unexpected"]);
	assert.match(messages.pop(), /^Usage:/);
	assert.equal(started, false);

	handleChatCommand("/autoexplore", context);
	assert.equal(started, true);
	assert.equal(messages.pop(), "Auto-exploring reachable teleport destinations.");

	context.getPlayer = () => ({ startTeleportAutoExplore: () => "no_targets" });
	autoExploreCommand.run(context, []);
	assert.equal(messages.pop(), "There are no teleport destinations to explore on this map.");
});
