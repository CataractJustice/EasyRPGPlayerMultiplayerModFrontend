import { getGameName } from "./url.js";

export function initPlayerIframe(playerFrame, gameId) {
	const playerParams = new URLSearchParams(window.location.search);
	playerParams.delete("game");
	playerParams.set("game", gameId);
	playerParams.set("patch-easyrpg", "");
	playerFrame.src = `/easyrpg-player.html?${playerParams.toString()}`;
}

export function whenPlayerReady(playerFrame, callback) {
	if (!playerFrame) {
		return;
	}

	const isReady = () => {
		const player = playerFrame.contentWindow?.easyrpgPlayer;
		return player && typeof player.sendName === "function";
	};

	if (isReady()) {
		callback();
		return;
	}

	let attempts = 0;
	const timer = setInterval(() => {
		if (isReady()) {
			clearInterval(timer);
			callback();
			return;
		}
		if (++attempts > 600) {
			clearInterval(timer);
		}
	}, 100);
}