import { loadItem, saveItem } from "./storage.js";
import { initI18n, t, onLanguageChange } from "./i18n.js";
import { setupLanguageSelector } from "./language-selector.js";
import { SOCIAL_LINKS } from "./config.js";
import { loadIcon } from "./socials.js";

const gameFrame = document.getElementById("game-page");
const stage = document.getElementById("mobile-stage");
const menu = document.getElementById("mobile-menu");
const menuToggle = document.getElementById("mobile-menu-toggle");
const menuClose = document.getElementById("mobile-menu-close");
const chatToggle = document.getElementById("mobile-chat-toggle");
const screenshotButton = document.getElementById("mobile-screenshot-button");
const screenshotStatus = document.getElementById("mobile-screenshot-status");
const fullscreenToggle = document.getElementById("mobile-fullscreen-toggle");
const touchControls = document.getElementById("touch-controls");
const touchActions = document.getElementById("touch-actions");
const touchControlSettings = document.getElementById("mobile-touch-control-settings");
const extraControlSettings = document.getElementById("mobile-extra-control-settings");
const testPlayButtons = document.querySelectorAll("[data-test-play]");
const mobileError = document.getElementById("mobile-error");
const params = new URLSearchParams(window.location.search);
const routeGame = decodeURIComponent(
	window.location.pathname.replace(/\/+$/, "").split("/").pop() || "",
);
const gameId = params.get("game") || (routeGame.includes(".") ? "" : routeGame);
const usesIntegratedChat = params.has("integrated-chat");
const testPlayEnabled = params.has("test-play");

async function setupSocials() {
	const actions = document.querySelector(".mobile-menu-actions");
	if (!actions) return;

	const socials = document.createElement("div");
	socials.className = "mobile-socials";

	for (const { name, url, icon } of SOCIAL_LINKS) {
		const svg = await loadIcon(icon);
		if (!svg) continue;

		const link = document.createElement("a");
		link.href = url;
		link.target = "_blank";
		link.rel = "noopener noreferrer";
		link.ariaLabel = name;
		link.title = name;
		link.className = "mobile-social-link";
		link.innerHTML = svg;
		socials.appendChild(link);
	}

	actions.appendChild(socials);
}

setupSocials();

initI18n().then(() => {
	if (!gameId) {
		mobileError.textContent = t("mobile.error.noGame");
		mobileError.hidden = false;
	} else {
		document.title = `${gameId} – ${t("app.name")}`;
		params.set("game", gameId);
		document.getElementById("desktop-version-link").href = `/game.html?${params}`;
		gameFrame.src = `/game.html?${params}`;
		setupMobileGame();
	}

	setupLanguageSelector();

	onLanguageChange(() => {
		document.title = `${gameId} – ${t("app.name")}`;
		if (!mobileError.hidden) {
			mobileError.textContent = t("mobile.error.noGame");
		}
		updateFullscreenState();
	});
});

function setupMobileGame() {
	const readyButtons = [
		chatToggle,
		screenshotButton,
		fullscreenToggle,
		document.getElementById("mobile-theme-toggle"),
		document.getElementById("mobile-account-toggle"),
		document.getElementById("mobile-savefiles"),
		document.getElementById("mobile-sprite-picker"),
		document.getElementById("mobile-screenshots"),
	];
	readyButtons.forEach((button) => {
		button.disabled = true;
	});

	const keyByControl = new Map(
		[...touchControls.querySelectorAll("[data-key]")].map((control) => [
			control,
			control.dataset.key,
		]),
	);
	const dpad = document.getElementById("touch-dpad");
	const dpadControls = new Map(
		[...dpad.querySelectorAll("[data-key]")].map((control) => [
			control.dataset.key,
			control,
		]),
	);
	const pressedPointers = new Map();
	const pressedKeyCounts = new Map();
	let gamePageWindow;
	let infoObserver;
	let gameOverlayObserver;
	let keyboardViewportCleanup;
	let wakeLock;
	let screenshotStatusTimeout;
	const connectedGamepads = new Set();

	function getPlayerCanvas() {
		const playerFrame = gamePageWindow?.document.getElementById("Player");
		return playerFrame?.contentDocument?.getElementById("canvas") ?? null;
	}

	function sendKey(type, code) {
		const canvas = getPlayerCanvas();
		if (!canvas) {
			return;
		}
		const KeyboardEvent = canvas.ownerDocument.defaultView.KeyboardEvent;
		const key = ({
			ControlLeft: "Control",
			Digit0: "0",
			Digit1: "1",
			Digit2: "2",
			Digit3: "3",
			Digit4: "4",
			Digit5: "5",
			Digit6: "6",
			Digit7: "7",
			Digit8: "8",
			Digit9: "9",
			KeyF: "f",
			KeyG: "g",
			ShiftLeft: "Shift",
		})[code] ?? code;
		canvas.dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true }));
		canvas.focus({ preventScroll: true });
	}

	function releasePointer(pointerId) {
		const pressed = pressedPointers.get(pointerId);
		if (!pressed) {
			return;
		}

		pressedPointers.delete(pointerId);
		const remaining = (pressedKeyCounts.get(pressed.key) ?? 1) - 1;
		if (![...pressedPointers.values()].some((entry) => entry.control === pressed.control)) {
			pressed.control.classList.remove("active");
		}
		if (remaining > 0) {
			pressedKeyCounts.set(pressed.key, remaining);
			return;
		}

		pressedKeyCounts.delete(pressed.key);
		sendKey("keyup", pressed.key);
	}

	function getDpadControlAtPoint(clientX, clientY, currentControl) {
		const rect = dpad.getBoundingClientRect();
		if (
			clientX < rect.left ||
			clientX > rect.right ||
			clientY < rect.top ||
			clientY > rect.bottom
		) {
			return null;
		}
		const centerX = rect.left + rect.width / 2;
		const centerY = rect.top + rect.height / 2;
		const deltaX = clientX - centerX;
		const deltaY = clientY - centerY;
		if (Math.hypot(deltaX, deltaY) < Math.min(rect.width, rect.height) / 6) {
			return currentControl;
		}
		const direction = Math.abs(deltaX) > Math.abs(deltaY)
			? deltaX > 0
				? "ArrowRight"
				: "ArrowLeft"
			: deltaY > 0
				? "ArrowDown"
				: "ArrowUp";
		return dpadControls.get(direction);
	}

	function pressControl(pointerId, control) {
		const key = keyByControl.get(control);
		if (!key || pressedPointers.get(pointerId)?.control === control) {
			return;
		}

		releasePointer(pointerId);
		pressedPointers.set(pointerId, { control, key });
		const count = pressedKeyCounts.get(key) ?? 0;
		pressedKeyCounts.set(key, count + 1);
		if (count === 0) {
			sendKey("keydown", key);
		}
		control.classList.add("active");
		void requestWakeLock();
	}

	touchControls.addEventListener("pointerdown", (event) => {
		const control = event.target.closest("[data-key]");
		if (!control) {
			return;
		}

		event.preventDefault();
		pressControl(event.pointerId, control);
		try {
			control.setPointerCapture(event.pointerId);
		} catch {
			// Pointer capture is optional; pointer events still work without it.
		}
	});

	touchControls.addEventListener("contextmenu", (event) => {
		event.preventDefault();
	});

	touchControls.addEventListener("pointermove", (event) => {
		if (!pressedPointers.has(event.pointerId)) {
			return;
		}

		const pressed = pressedPointers.get(event.pointerId);
		let control;
		if (dpad.contains(pressed.control)) {
			control = getDpadControlAtPoint(event.clientX, event.clientY, pressed.control);
		} else {
			control = document
				.elementFromPoint(event.clientX, event.clientY)
				?.closest("[data-key]");
		}
		if (control) {
			pressControl(event.pointerId, control);
		} else {
			releasePointer(event.pointerId);
		}
	});

	for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
		touchControls.addEventListener(eventName, (event) => {
			releasePointer(event.pointerId);
		});
	}

	function getExtraControlButton(setting) {
		const code = setting.dataset.extraControlSetting;
		const button = touchActions.querySelector(`[data-extra-control="${code}"]`);
		if (!button) {
			throw new Error(`The touch button for ${code} is missing.`);
		}
		return button;
	}

	function setExtraControlEnabled(setting, enabled) {
		const code = setting.dataset.extraControlSetting;
		const button = getExtraControlButton(setting);
		if (!enabled) {
			for (const [pointerId, pressed] of pressedPointers) {
				if (pressed.control === button) {
					releasePointer(pointerId);
				}
			}
		}
		button.hidden = !enabled;
		saveItem(`mobile-extra-touch-button-${code}`, String(enabled));
	}

	for (const setting of extraControlSettings.querySelectorAll("[data-extra-control-setting]")) {
		const code = setting.dataset.extraControlSetting;
		const enabled = loadItem(`mobile-extra-touch-button-${code}`) === "true";
		setting.checked = enabled;
		getExtraControlButton(setting).hidden = !enabled;
	}
	const opacityProperties = {
		"dpad-opacity": "--touch-dpad-opacity",
		"apad-opacity": "--touch-apad-opacity",
	};
	for (const setting of touchControlSettings.querySelectorAll("[data-touch-control-setting]")) {
		const name = setting.dataset.touchControlSetting;
		const storageKey = `mobile-touch-control-${name}`;
		let savedValue = loadItem(storageKey);
		let migratedValue = false;
		if (savedValue === null && opacityProperties[name]) {
			const oldName = name.replace("-opacity", "-transparency");
			const oldValue = loadItem(`mobile-touch-control-${oldName}`);
			const oldNumber = Number(oldValue);
			if (oldValue !== null && Number.isFinite(oldNumber)) {
				savedValue = String(Math.min(100, Math.max(5, 100 - oldNumber)));
				migratedValue = true;
			}
		}
		if (
			setting instanceof HTMLSelectElement &&
			[...setting.options].some((option) => option.value === savedValue)
		) {
			setting.value = savedValue;
		} else if (setting instanceof HTMLInputElement && setting.type === "range") {
			const numericValue = Number(savedValue);
			if (savedValue !== null && Number.isFinite(numericValue)) {
				setting.value = String(numericValue);
			}
		}
		const applySetting = () => {
			touchControls.setAttribute(`data-${name}`, setting.value);
			const opacityVariable = opacityProperties[name];
			if (opacityVariable) {
				touchControls.style.setProperty(
					opacityVariable,
					String(Number(setting.value) / 100),
				);
			}
			const output = touchControlSettings.querySelector(
				`[data-touch-control-output="${name}"]`,
			);
			if (output) {
				output.value = `${setting.value}%`;
			}
		};
		applySetting();
		if (migratedValue) {
			saveItem(storageKey, setting.value);
		}
		setting.addEventListener("input", applySetting);
		setting.addEventListener("change", () => {
			applySetting();
			saveItem(`mobile-touch-control-${name}`, setting.value);
		});
	}
	extraControlSettings.addEventListener("change", (event) => {
		const setting = event.target.closest("[data-extra-control-setting]");
		if (setting) {
			setExtraControlEnabled(setting, setting.checked);
		}
	});
	testPlayButtons.forEach((button) => {
		button.hidden = !testPlayEnabled;
	});

	// Fullscreen must expand the whole mobile stage, not the game frame inside
	// the iframe, otherwise the touch controls and toolbar stay hidden.
	const fullscreen = {
		enabled: document.fullscreenEnabled && typeof stage.requestFullscreen === "function",
		isActive: () => document.fullscreenElement === stage,
		toggle() {
			if (document.fullscreenElement) {
				return document.exitFullscreen();
			}
			return stage.requestFullscreen();
		},
	};

	// The game page builds its own fullscreen API asynchronously, after the
	// iframe load event. Share the stage based API once it is available so the
	// game page's fullscreen button also expands the whole mobile stage.
	function shareFullscreenApi(attempt = 0) {
		const gameApi = gamePageWindow?.EasyRPGMultiplayer;
		if (!gameApi) {
			if (attempt < 600) {
				window.setTimeout(() => shareFullscreenApi(attempt + 1), 100);
			}
			return;
		}
		gameApi.fullscreen = fullscreen;
	}

	function setMenuOpen(open, restoreFocus = true) {
		menu.hidden = !open;
		menuToggle.setAttribute("aria-expanded", String(open));
		if (open) {
			menuClose.focus();
		} else if (restoreFocus) {
			menuToggle.focus();
		}
	}

	menuToggle.addEventListener("click", () => setMenuOpen(menu.hidden));
	menuClose.addEventListener("click", () => setMenuOpen(false));
	document.addEventListener("pointerdown", (event) => {
		if (
			!menu.hidden &&
			!menu.contains(event.target) &&
			event.target !== menuToggle
		) {
			setMenuOpen(false, false);
		}
	});

	function getGameDocument() {
		return gamePageWindow?.document ?? null;
	}

	// Windows opened inside the game page (account menu and dialogs, save
	// manager, sprite picker, saved screenshots) must cover the mobile touch
	// controls and toolbar, which live in this document above the iframe.
	function syncGameOverlay() {
		const gameDocument = getGameDocument();
		if (!gameDocument) {
			document.body.classList.remove("game-overlay-open");
			return;
		}
		const accountMenuOpen = gameDocument
			.getElementById("account-menu")
			?.classList.contains("account-menu--open") ?? false;
		const dialogOpen = gameDocument.querySelector("dialog[open]") !== null;
		const modalOpen = [
			...gameDocument.querySelectorAll("#sprite-modal, #frames-modal, #overrides-modal, #screenshots-modal"),
		].some((modal) => !modal.hidden);
		document.body.classList.toggle(
			"game-overlay-open",
			accountMenuOpen || dialogOpen || modalOpen,
		);
	}

	function closeAccountMenu() {
		const accountMenu = getGameDocument()?.getElementById("account-menu");
		if (!accountMenu?.classList.contains("account-menu--open")) {
			return;
		}
		getGameDocument()?.getElementById("account-menu-toggle")?.click();
	}

	function setChatOpen(open) {
		const gameDocument = getGameDocument();
		const chatContainer = gameDocument?.querySelector(".chat-container");
		if (!chatContainer) {
			throw new Error("The game chat panel is not available.");
		}

		if (!open && gameDocument.activeElement?.matches("#chat-input, #username-input")) {
			gameDocument.activeElement.blur();
		}
		chatContainer.dataset.mobileClosed = String(!open);
		chatToggle.setAttribute("aria-expanded", String(open));
		chatToggle.setAttribute("aria-label", open ? t("mobile.closeWebChat") : t("mobile.openWebChat"));
		document.body.classList.toggle("chat-open", open);
		syncChatButtonState();
	}

	function syncChatButtonState() {
		const activeElement = getGameDocument()?.activeElement;
		const inputFocused = activeElement?.matches("#chat-input, #username-input") ?? false;
		const webChatOpen =
			!usesIntegratedChat && chatToggle.getAttribute("aria-expanded") === "true";
		chatToggle.classList.toggle("is-chat-focused", inputFocused || webChatOpen);
	}

	chatToggle.addEventListener("click", () => {
		const api = gamePageWindow?.EasyRPGMultiplayer;
		if (usesIntegratedChat) {
			if (typeof api?.focusChatInputNow !== "function") {
				throw new Error("Integrated chat is not ready.");
			}
			api.focusChatInputNow();
			return;
		}

		const isOpen = chatToggle.getAttribute("aria-expanded") === "true";
		setChatOpen(!isOpen);
		if (!isOpen && !menu.hidden) {
			setMenuOpen(false, false);
		}
	});

	screenshotButton.addEventListener("click", async () => {
		window.clearTimeout(screenshotStatusTimeout);
		screenshotButton.disabled = true;
		screenshotStatus.hidden = true;
		screenshotStatus.textContent = "";
		try {
			const takeScreenshot = gamePageWindow?.EasyRPGMultiplayer?.downloadScreenshot;
			if (typeof takeScreenshot !== "function") {
				throw new Error(t("mobile.screenshotNotReady"));
			}
			await takeScreenshot();
			screenshotStatus.textContent = t("save.status.screenshotDownloaded");
			screenshotStatus.hidden = false;
			screenshotStatusTimeout = window.setTimeout(() => {
				screenshotStatus.textContent = "";
				screenshotStatus.hidden = true;
			}, 2500);
		} catch (error) {
			console.error("Could not download game screenshot:", error);
			screenshotStatus.textContent = error instanceof Error ? error.message : String(error);
		} finally {
			screenshotStatus.hidden = false;
			screenshotButton.disabled = false;
		}
	});

	document.getElementById("mobile-theme-toggle").addEventListener("click", () => {
		const themeToggle = getGameDocument()?.getElementById("theme-toggle");
		if (!themeToggle) {
			return;
		}
		themeToggle.click();
		syncTheme();
	});

	document.getElementById("mobile-account-toggle").addEventListener("click", () => {
		getGameDocument()?.getElementById("account-menu-toggle")?.click();
		setMenuOpen(false, false);
	});

	document.getElementById("mobile-savefiles").addEventListener("click", () => {
		if (typeof gamePageWindow?.openSaveFileManager !== "function") {
			throw new Error("The save file manager is not ready.");
		}
		gamePageWindow.openSaveFileManager(gameId);
		setMenuOpen(false, false);
	});

	document.getElementById("mobile-sprite-picker").addEventListener("click", () => {
		if (typeof gamePageWindow?.openSpritePicker !== "function") {
			throw new Error("The sprite picker is not ready.");
		}
		gamePageWindow.openSpritePicker();
		setMenuOpen(false, false);
	});

	document.getElementById("mobile-screenshots").addEventListener("click", () => {
		if (typeof gamePageWindow?.openSavedScreenshots !== "function") {
			throw new Error("The saved screenshots menu is not ready.");
		}
		gamePageWindow.openSavedScreenshots(gameId);
		setMenuOpen(false, false);
	});

	function syncTheme() {
		document.documentElement.classList.toggle(
			"light",
			getGameDocument()?.documentElement.classList.contains("light") ?? false,
		);
	}

	function updateGameInfo() {
		const gameDocument = getGameDocument();
		if (!gameDocument) {
			return;
		}

		const info = [
			["map-id", "mobile-map-id"],
		];
		for (const [sourceId, targetId] of info) {
			const source = gameDocument.getElementById(sourceId);
			const target = document.getElementById(targetId);
			if (source && target) {
				target.textContent = source.textContent || "—";
			}
		}

		const sourceConn = gameDocument.getElementById("connection-status");
		const targetConn = document.getElementById("mobile-connection-status");
		if (sourceConn && targetConn) {
			targetConn.classList.toggle("connected", sourceConn.classList.contains("connected"));
			targetConn.setAttribute("aria-label", sourceConn.getAttribute("aria-label") || "Not connected");
		}
	}

	function installMobileLayout() {
		gamePageWindow = gameFrame.contentWindow;
		const gameDocument = getGameDocument();
		if (!gameDocument) {
			throw new Error("The game page could not be accessed.");
		}

		gameDocument.addEventListener("click", (event) => {
			const anchor = event.target.closest("a[href]");
			if (
				!anchor ||
				event.defaultPrevented ||
				event.button !== 0 ||
				event.metaKey ||
				event.ctrlKey ||
				event.shiftKey ||
				event.altKey ||
				(anchor.target && anchor.target.toLowerCase() !== "_self") ||
				anchor.hasAttribute("download")
			) {
				return;
			}

			const destination = new URL(anchor.href, gamePageWindow.location.href);
			if (
				destination.origin !== window.location.origin ||
				(destination.pathname === gamePageWindow.location.pathname &&
					destination.search === gamePageWindow.location.search)
			) {
				return;
			}

			event.preventDefault();
			window.location.assign(destination.href);
		});

		const mobileStyles = gameDocument.createElement("style");
		mobileStyles.textContent = `
			html, body { width: 100%; height: 100%; overflow: hidden; }
			html, body, body * {
				-webkit-user-select: none !important;
				user-select: none !important;
			}
			.chat-message .message-meta,
			.chat-message .message-meta *,
			.chat-message .message-text,
			.chat-message .message-text *,
			#chat-input,
			#username-input {
				-webkit-user-select: text !important;
				user-select: text !important;
			}
			.chat-message .message-meta button,
			.chat-message .message-text button {
				-webkit-user-select: none !important;
				user-select: none !important;
			}
			body { display: block; min-height: 0; }
			.header, #side-menu, .footer { display: none !important; }
			main#game-main {
				position: fixed; inset: 0; display: block; width: 100%; height: 100dvh;
				min-height: 0; margin: 0; padding: 0; overflow: hidden;
			}
			.player-container, #player-wrapper, #Player {
				position: absolute; inset: 0; display: block; width: 100% !important;
				height: 100% !important; max-width: none; margin: 0; padding: 0;
			}
			#player-wrapper { border: 0 !important; border-radius: 0 !important; }
			.chat-container {
				position: fixed; z-index: 20; inset: 0 0 0 auto;
				width: min(78vw, 22rem) !important; max-width: calc(100vw - 4.5rem);
				height: 100dvh !important; margin: 0; border-radius: 0;
				box-shadow: -0.5rem 0 1.5rem rgb(0 0 0 / 40%);
			}
			.chat-container[data-mobile-closed="true"] { display: none !important; }
			.account-menu {
				position: fixed; top: calc(env(safe-area-inset-top, 0px) + 3.75rem);
				left: calc(env(safe-area-inset-left, 0px) + 0.5rem); right: auto;
				width: min(22rem, calc(100vw - 1rem));
				max-height: calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 4.5rem);
				overflow-y: auto; overscroll-behavior: contain;
			}
			.account-menu-item { min-height: 48px; padding-right: 3.5rem; }
			.mobile-account-menu-close {
				position: absolute; top: 0.25rem; right: 0.25rem;
				width: 44px; height: 44px; border: 1px solid var(--color-border-default);
				border-radius: var(--radius-md); background: var(--color-bg-button);
				color: var(--color-text-primary); font-size: 1.4rem; cursor: pointer;
			}
			.chat-container.mobile-keyboard-chat-active.visually-hidden {
				position: fixed; inset: 0; width: auto; height: auto; margin: 0;
				overflow: visible; clip: auto; white-space: normal;
				background: transparent; box-shadow: none; z-index: 35;
			}
			.chat-container.mobile-keyboard-chat-active.visually-hidden > :not(#chat-form):not(#username-prompt):not(#emoji-picker):not(#emoji-search):not(#command-suggestions) {
				display: none !important;
			}
			.chat-container.mobile-keyboard-chat-active #chat-form:not([hidden]),
			.chat-container.mobile-keyboard-chat-active #username-prompt:not([hidden]) {
				position: fixed !important;
				left: var(--mobile-vv-center-x, 50%) !important;
				top: var(--mobile-vv-bottom, 100dvh) !important;
				right: auto !important;
				bottom: auto !important;
				transform: translate(-50%, -100%) !important;
				width: min(90vw, calc(var(--mobile-vv-width, 100vw) * 0.9)) !important;
				z-index: 40 !important;
				pointer-events: auto !important;
				border: 1px solid var(--color-border-accent) !important;
				border-radius: var(--radius-md) !important;
				box-shadow: 0 8px 28px rgb(0 0 0 / 65%) !important;
			}
			.chat-container.mobile-keyboard-chat-active #chat-form:not([hidden]) {
			}
			.chat-container.mobile-keyboard-chat-active #chat-form .chat-scope-toggle {
				width: 66px;
				font-size: calc(var(--font-size-md) * 1.5);
			}
			.chat-container.mobile-keyboard-chat-active #chat-form .chat-input {
				padding: 0 calc(var(--space-lg) * 1.5);
				font-size: calc(var(--font-size-lg) * 1.5);
			}
			.chat-container.mobile-keyboard-chat-active #chat-form .chat-input-emoji {
				width: 30px;
				height: 30px;
				margin: 0 1.5px;
			}
			.chat-container.mobile-keyboard-chat-active #chat-form .chat-emoji-toggle {
				width: calc(var(--form-height) * 1.5);
			}
			.chat-container.mobile-keyboard-chat-active #chat-form .chat-emoji-toggle svg {
				width: 27px;
				height: 27px;
			}
			.chat-container.mobile-keyboard-chat-active #username-prompt .username-prompt-form {
				height: calc(var(--form-height) * 1.5);
			}
			.chat-container.mobile-keyboard-chat-active #username-prompt .username-prompt-input {
				padding: 0 calc(var(--space-lg) * 1.5);
				font-size: calc(var(--font-size-lg) * 1.5);
			}
			.chat-container.mobile-keyboard-chat-active #username-prompt .username-prompt-submit {
				padding: 0 calc(var(--space-lg) * 1.5);
				font-size: calc(var(--font-size-md) * 1.5);
			}
			.chat-container.mobile-keyboard-chat-active #emoji-search:not([hidden]),
			.chat-container.mobile-keyboard-chat-active #emoji-picker:not([hidden]),
			.chat-container.mobile-keyboard-chat-active #command-suggestions:not([hidden]) {
				position: fixed !important;
				left: var(--mobile-vv-center-x, 50%) !important;
				top: calc(var(--mobile-vv-bottom, 100dvh) - (var(--form-height) * 1.5) - 4px) !important;
				right: auto !important;
				bottom: auto !important;
				transform: translate(-50%, -100%) !important;
				width: min(90vw, calc(var(--mobile-vv-width, 100vw) * 0.9)) !important;
				max-height: max(80px, calc(var(--mobile-vv-height, 100dvh) - (var(--form-height) * 1.5) - 16px)) !important;
				z-index: 41 !important;
				pointer-events: auto !important;
				border: 1px solid var(--color-border-default) !important;
				border-radius: var(--radius-md) !important;
				box-shadow: 0 -4px 20px rgb(0 0 0 / 50%) !important;
			}
		`;
		gameDocument.head.append(mobileStyles);
		const desktopPlayerActions = gameDocument.getElementById("game-player-actions");
		if (desktopPlayerActions) {
			desktopPlayerActions.hidden = true;
		}
		const chatHeaderActions = gameDocument.getElementById("chat-header-actions");
		if (chatHeaderActions) {
			chatHeaderActions.hidden = true;
		}

		gameOverlayObserver?.disconnect();
		gameOverlayObserver = new gamePageWindow.MutationObserver(syncGameOverlay);
		const accountMenu = gameDocument.getElementById("account-menu");
		if (accountMenu) {
			gameOverlayObserver.observe(accountMenu, {
				attributes: true,
				attributeFilter: ["class", "hidden"],
			});
			gameDocument.addEventListener("pointerdown", (event) => {
				if (
					accountMenu.classList.contains("account-menu--open") &&
					!accountMenu.contains(event.target)
				) {
					closeAccountMenu();
				}
			}, true);
			if (!accountMenu.querySelector(".mobile-account-menu-close")) {
				const closeButton = gameDocument.createElement("button");
				closeButton.type = "button";
				closeButton.className = "mobile-account-menu-close";
				closeButton.setAttribute("aria-label", "Close account menu");
				closeButton.textContent = "×";
				closeButton.addEventListener("click", (event) => {
					event.stopPropagation();
					gameDocument.getElementById("account-menu-toggle")?.click();
				});
				accountMenu.prepend(closeButton);
			}
		}
		const playerFrame = gameDocument.getElementById("Player");
		let playerDocumentWithAccountListener;
		const listenForOutsidePlayerTap = () => {
			const playerDocument = playerFrame?.contentDocument;
			if (!playerDocument || playerDocument === playerDocumentWithAccountListener) {
				return;
			}
			playerDocumentWithAccountListener = playerDocument;
			const selectionStyle = playerDocument.createElement("style");
			selectionStyle.textContent = `
				html, body, body * {
					-webkit-user-select: none !important;
					user-select: none !important;
				}
			`;
			playerDocument.head.append(selectionStyle);
			playerDocument.addEventListener("pointerdown", (event) => {
				if (accountMenu?.classList.contains("account-menu--open")) {
					event.preventDefault();
					event.stopPropagation();
					closeAccountMenu();
				}
			}, true);
		};
		playerFrame?.addEventListener("load", listenForOutsidePlayerTap);
		listenForOutsidePlayerTap();
		document.addEventListener("pointerdown", closeAccountMenu);
		for (const dialog of gameDocument.querySelectorAll("dialog")) {
			gameOverlayObserver.observe(dialog, {
				attributes: true,
				attributeFilter: ["open"],
			});
		}
		for (const modal of gameDocument.querySelectorAll(
			"#sprite-modal, #frames-modal, #overrides-modal, #screenshots-modal",
		)) {
			gameOverlayObserver.observe(modal, {
				attributes: true,
				attributeFilter: ["hidden"],
			});
		}
		syncGameOverlay();

		const chatContainer = gameDocument.querySelector(".chat-container");
		chatToggle.disabled = false;
		if (usesIntegratedChat) {
			chatToggle.removeAttribute("aria-expanded");
			chatToggle.setAttribute("aria-label", "Focus integrated chat (Tab)");
		} else {
			chatToggle.setAttribute("aria-expanded", "false");
			chatToggle.setAttribute("aria-label", "Open web chat");
		}
		chatToggle.classList.remove("is-chat-focused");
		document.body.classList.remove("chat-open");
		if (chatContainer && !usesIntegratedChat) {
			chatContainer.dataset.mobileClosed = "true";
		}

		infoObserver?.disconnect();
		const chatHeader = gameDocument.querySelector(".chat-header");
		if (chatHeader) {
			infoObserver = new gamePageWindow.MutationObserver(updateGameInfo);
			infoObserver.observe(chatHeader, {
				childList: true,
				characterData: true,
				subtree: true,
			});
		}
		gameDocument.addEventListener("focusin", syncChatButtonState);
		gameDocument.addEventListener("focusout", () => {
			window.requestAnimationFrame(syncChatButtonState);
		});

		keyboardViewportCleanup?.();
		const isChatInputElement = (el) => el?.matches?.("#chat-input, #username-input") ?? false;
		const isWithinChatControls = (el) =>
			el?.closest?.("#chat-form, #username-prompt, #emoji-picker, #emoji-search, #command-suggestions") !== null;
		const shouldFloatForViewport = () => {
			const vv = window.visualViewport;
			const keyboardOpen = vv ? (window.innerHeight - vv.height > 100) : false;
			return window.matchMedia("(pointer: coarse)").matches || keyboardOpen;
		};
		const updateViewportVars = () => {
			const vv = window.visualViewport;
			const width = vv?.width ?? window.innerWidth;
			const height = vv?.height ?? window.innerHeight;
			const offsetLeft = vv?.offsetLeft ?? 0;
			const offsetTop = vv?.offsetTop ?? 0;
			const rootStyle = gameDocument.documentElement.style;
			rootStyle.setProperty("--mobile-vv-width", `${width}px`);
			rootStyle.setProperty("--mobile-vv-height", `${height}px`);
			rootStyle.setProperty("--mobile-vv-center-x", `${offsetLeft + width / 2}px`);
			rootStyle.setProperty("--mobile-vv-bottom", `${offsetTop + height}px`);
		};
		const syncKeyboardChatState = () => {
			const activeEl = gameDocument.activeElement;
			const chatFocused =
				isChatInputElement(activeEl) ||
				(chatContainer?.classList.contains("mobile-keyboard-chat-active") && isWithinChatControls(activeEl));
			const active = Boolean(chatContainer && chatFocused && shouldFloatForViewport());
			if (active) {
				updateViewportVars();
			}
			chatContainer?.classList.toggle("mobile-keyboard-chat-active", active);
			document.body.classList.toggle("mobile-keyboard-chat-active", active);
		};
		const onFocusOutKeyboardChat = () => {
			window.requestAnimationFrame(syncKeyboardChatState);
		};
		const chatForm = gameDocument.getElementById("chat-form");
		const onChatFormSubmit = () => {
			if (!shouldFloatForViewport()) {
				return;
			}
			window.setTimeout(() => {
				const chatInput = gameDocument.getElementById("chat-input");
				if (gameDocument.activeElement === chatInput) {
					chatInput?.blur();
				}
				syncKeyboardChatState();
				syncChatButtonState();
			});
		};
		chatForm?.addEventListener("submit", onChatFormSubmit);
		gameDocument.addEventListener("focusin", syncKeyboardChatState);
		gameDocument.addEventListener("focusout", onFocusOutKeyboardChat);
		window.visualViewport?.addEventListener("resize", syncKeyboardChatState);
		window.visualViewport?.addEventListener("scroll", syncKeyboardChatState);
		window.addEventListener("resize", syncKeyboardChatState);
		keyboardViewportCleanup = () => {
			chatForm?.removeEventListener("submit", onChatFormSubmit);
			gameDocument.removeEventListener("focusin", syncKeyboardChatState);
			gameDocument.removeEventListener("focusout", onFocusOutKeyboardChat);
			window.visualViewport?.removeEventListener("resize", syncKeyboardChatState);
			window.visualViewport?.removeEventListener("scroll", syncKeyboardChatState);
			window.removeEventListener("resize", syncKeyboardChatState);
			document.body.classList.remove("mobile-keyboard-chat-active");
		};
		syncKeyboardChatState();

		shareFullscreenApi();
		readyButtons.forEach((button) => {
			button.disabled = false;
		});
		fullscreenToggle.hidden = !fullscreen.enabled;

		syncTheme();
		updateGameInfo();
		syncChatButtonState();
	}

	gameFrame.addEventListener("load", installMobileLayout);

	fullscreenToggle.addEventListener("click", () => {
		if (!fullscreen.enabled) {
			return;
		}
		Promise.resolve(fullscreen.toggle()).catch((error) => {
			console.error("Could not toggle fullscreen", error);
		});
	});

	function updateFullscreenState() {
		const active = document.fullscreenElement === stage;
		stage.classList.toggle("is-fullscreen", active);
		const label = active ? t("game.fullscreen.exit") : t("game.fullscreen.enter");
		fullscreenToggle.setAttribute("aria-label", label);
		fullscreenToggle.title = label;
	}
	document.addEventListener("fullscreenchange", updateFullscreenState);

	window.addEventListener("gamepadconnected", (event) => {
		connectedGamepads.add(event.gamepad.index);
		updateTouchControlsVisibility();
	});
	window.addEventListener("gamepaddisconnected", (event) => {
		connectedGamepads.delete(event.gamepad.index);
		updateTouchControlsVisibility();
	});

	function updateTouchControlsVisibility() {
		document.body.classList.toggle("gamepad-connected", connectedGamepads.size > 0);
	}

	async function requestWakeLock() {
		if (!navigator.wakeLock?.request || wakeLock) {
			return;
		}
		try {
			wakeLock = await navigator.wakeLock.request("screen");
			wakeLock.addEventListener("release", () => {
				wakeLock = null;
			});
		} catch (error) {
			console.info("Screen wake lock is unavailable", error);
		}
	}

	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") {
			void requestWakeLock();
		}
	});
}
