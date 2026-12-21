import assert from "node:assert/strict";
import test from "node:test";
import { initPlayerIframe } from "../src/game-player.js";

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
		assert.equal(playerUrl.searchParams.has("--patch-easyrpg"), true);
		assert.equal(playerUrl.searchParams.get("--patch-easyrpg"), "");
	} finally {
		if (originalWindow) {
			Object.defineProperty(globalThis, "window", originalWindow);
		} else {
			delete globalThis.window;
		}
	}
});
