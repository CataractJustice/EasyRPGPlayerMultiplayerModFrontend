import assert from "node:assert/strict";
import test from "node:test";
import { initPlayerIframe } from "../src/game-player.js";
import { forwardReconnect } from "../src/multiplayer-api.js";

test("player iframe URL enables EasyRPG extensions and preserves search parameters", () => {
	const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
	try {
		globalThis.window = { location: { search: "?lang=fr&game=old-game" } };
		const playerFrame = {};

		initPlayerIframe(playerFrame, "new-game");

		const playerUrl = new URL(playerFrame.src, "https://example.com");
		assert.equal(playerUrl.pathname, "/easyrpg-player.html");
		assert.equal(playerUrl.searchParams.get("lang"), "fr");
		assert.equal(playerUrl.searchParams.get("game"), "new-game");
		assert.equal(playerUrl.searchParams.has("patch-easyrpg"), true);
		assert.equal(playerUrl.searchParams.get("patch-easyrpg"), "");
	} finally {
		if (originalWindow) {
			Object.defineProperty(globalThis, "window", originalWindow);
		} else {
			delete globalThis.window;
		}
	}
});

test("forwardReconnect calls easyrpgPlayer.reconnect when available and no-ops otherwise", () => {
	let called = 0;
	forwardReconnect({
		contentWindow: {
			easyrpgPlayer: {
				reconnect() {
					called += 1;
				}
			}
		}
	});
	assert.equal(called, 1);

	assert.doesNotThrow(() => {
		forwardReconnect(null);
		forwardReconnect({});
		forwardReconnect({ contentWindow: {} });
		forwardReconnect({ contentWindow: { easyrpgPlayer: {} } });
	});
});
