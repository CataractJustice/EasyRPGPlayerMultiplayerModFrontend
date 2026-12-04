import { getApiBaseUrl } from "./config.js";

let allowUnload = false;

export function setAllowUnload(value) {
	allowUnload = value;
}

export function getAllowUnload() {
	return allowUnload;
}

export function reloadPage() {
	allowUnload = true;
	window.location.reload();
}

export function setupBeforeUnloadGuard() {
	window.addEventListener("beforeunload", (event) => {
		if (allowUnload) {
			return;
		}
		event.preventDefault();
		event.returnValue = "";
	});
}

export function startPlaytimeTracker(auth, gameId) {
	let pendingSeconds = 0;
	let lastTick = Date.now();

	const flush = (useBeacon = false) => {
		const accountId = auth.accountId;
		const seconds = Math.floor(pendingSeconds);
		pendingSeconds = 0;

		if (!accountId || seconds <= 0) {
			return;
		}

		const body = JSON.stringify({ gameId, seconds });
		const url = `${getApiBaseUrl()}/api/account/playtime`;

		if (useBeacon && typeof navigator.sendBeacon === "function") {
			navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
		} else {
			fetch(url, {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body
			}).catch(() => {});
		}
	};

	setInterval(() => {
		const now = Date.now();
		const delta = (now - lastTick) / 1000;
		lastTick = now;

		if (document.visibilityState === "visible" && auth.accountId) {
			pendingSeconds += delta;
		}

		if (pendingSeconds >= 30) {
			flush();
		}
	}, 5000);

	document.addEventListener("visibilitychange", () => {
		lastTick = Date.now();
		if (document.visibilityState === "hidden") {
			flush(true);
		}
	});

	window.addEventListener("pagehide", () => flush(true));
}