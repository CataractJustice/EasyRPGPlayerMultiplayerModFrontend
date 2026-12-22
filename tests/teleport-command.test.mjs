import assert from "node:assert/strict";
import test from "node:test";
import { teleportCommand } from "../src/commands/teleport.js";

const originalFetch = globalThis.fetch;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

function restoreGlobals() {
	globalThis.fetch = originalFetch;
	if (originalWindow) {
		Object.defineProperty(globalThis, "window", originalWindow);
	} else {
		delete globalThis.window;
	}
}

test("teleport autocomplete only suggests accepted friends", async () => {
	globalThis.window = { gameId: "test-game", __API_BASE_URL__: "/" };
	globalThis.fetch = async () => new Response(JSON.stringify({
		friends: [
			{ id: "123", name: "Friend", accountType: "registered" },
		],
	}), { status: 200 });

	try {
		const suggestions = await teleportCommand.autocomplete[0]({});
		assert.deepEqual(suggestions.map(({ value, label }) => ({ value, label })), [
			{ value: "123", label: "Friend" },
		]);
	} finally {
		restoreGlobals();
	}
});

test("teleport command uses the friend's private location", async () => {
	globalThis.window = { gameId: "test-game", __API_BASE_URL__: "/" };
	const requestedUrls = [];
	globalThis.fetch = async (url) => {
		requestedUrls.push(String(url));
		if (String(url) === "/api/friends") {
			return new Response(JSON.stringify({
				friends: [{ id: "123", name: "Friend" }],
			}), { status: 200 });
		}
		return new Response(JSON.stringify({ mapId: 7, x: 12, y: 34 }), { status: 200 });
	};

	const messages = [];
	const teleports = [];
	try {
		await teleportCommand.run({
			showMessage: (message) => messages.push(message),
			getPlayer: () => ({
				teleportToLocation: (...location) => {
					teleports.push(location);
					return true;
				},
			}),
		}, ["Friend"]);

		assert.deepEqual(teleports, [[7, 12, 34]]);
		assert.match(requestedUrls[1], /^\/api\/friends\/123\/location\?game=test-game$/);
		assert.equal(messages.at(-1), "Teleporting to Friend.");
	} finally {
		restoreGlobals();
	}
});

test("teleport refuses a response with invalid tile coordinates", async () => {
	globalThis.window = { gameId: "test-game", __API_BASE_URL__: "/" };
	globalThis.fetch = async (url) => new Response(JSON.stringify(
		String(url) === "/api/friends"
			? { friends: [{ id: "123", name: "Friend" }] }
			: { mapId: 7, x: 512, y: 34 }
	), { status: 200 });

	const messages = [];
	let teleported = false;
	try {
		await teleportCommand.run({
			showMessage: (message) => messages.push(message),
			getPlayer: () => ({
				teleportToLocation: () => {
					teleported = true;
					return true;
				},
			}),
		}, ["123"]);

		assert.equal(teleported, false);
		assert.equal(messages.at(-1), "That friend's location is unavailable right now.");
	} finally {
		restoreGlobals();
	}
});
