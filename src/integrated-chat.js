/**
 * Integrated chat bridge (browser build, ?integrated-chat).
 *
 * The chat is drawn inside the game, but the web chat stays in charge of
 * everything: its own inputs and event handlers do the typing, keyboard and
 * clipboard handling, message submission, the guest username prompt and all
 * networking. The web chat is only hidden visually (not display:none, so its
 * inputs can still receive focus).
 *
 * This bridge forwards to the player what the web chat shows:
 *  - every message displayed in the web chat log
 *  - the state of the active input (username prompt or chat input)
 *  - username errors
 *  - chat keys pressed in the web input: Up/Down scroll the in-game log,
 *    F8 shows/hides global messages
 * and hands keyboard focus back and forth between the game and the web input.
 *
 * It also provides fullscreen for the player's fullscreen button: the whole
 * game area goes fullscreen, see `fullscreen` below.
 */
import { getChatInputDisplayState } from "./chat-input.js";

export function setupIntegratedChat({ chat, playerFrame, elements }) {
	const {
		chatContainer,
		chatForm,
		chatInput,
		commandSuggestions,
		usernamePrompt,
		usernameInput,
		usernameError,
		fullscreenArea
	} = elements;

	chatContainer.classList.add("visually-hidden");
	// Clicks always belong to the game; the inputs are focused from code
	chatContainer.style.pointerEvents = "none";
	if (commandSuggestions && fullscreenArea && !matchMedia("(pointer: coarse)").matches) {
		fullscreenArea.append(commandSuggestions);
		commandSuggestions.classList.add("integrated-command-suggestions");
		const positionSuggestions = () => {
			if (commandSuggestions.hidden) {
				return;
			}
			const rect = playerFrame.getBoundingClientRect();
			const width = Math.min(320, rect.width * 0.4);
			commandSuggestions.style.left = `${Math.max(0, rect.right - width)}px`;
			commandSuggestions.style.top = `${Math.max(0, rect.bottom - 64 - Math.min(280, rect.height * 0.5))}px`;
			commandSuggestions.style.width = `${width}px`;
			commandSuggestions.style.maxHeight = `${Math.max(80, Math.min(280, rect.height * 0.5))}px`;
		};
		new MutationObserver(positionSuggestions).observe(commandSuggestions, {
			attributes: true,
			attributeFilter: ["hidden"],
		});
		window.addEventListener("resize", positionSuggestions);
		window.addEventListener("scroll", positionSuggestions, true);
	}
	// Up/Down scroll the in-game log instead of the hidden web log
	chat.arrowKeysScrollLog = false;

	const player = () => playerFrame?.contentWindow?.easyrpgPlayer;
	const isReady = () => typeof player()?.setChatInputState === "function";

	const promptVisible = () => !usernamePrompt.hidden;
	const activeInput = () => (promptVisible() ? usernameInput : chatInput);
	// The player counts characters (code points), JavaScript counts UTF-16 units
	const toCodePoints = (text, index) => Array.from(text.slice(0, index)).length;

	let pendingMessages = [];

	function forwardMessage(entry) {
		if (!isReady()) {
			pendingMessages.push(entry);
			return;
		}
		player().addChatMessage(entry.author, entry.message, !!entry.isGlobal, !!entry.isPersonal);
	}

	// Several events fire per keystroke (input, keyup, selectionchange...):
	// send the state at most once per frame.
	let forwardScheduled = false;
	function scheduleForward() {
		if (forwardScheduled) {
			return;
		}
		forwardScheduled = true;
		requestAnimationFrame(() => {
			forwardScheduled = false;
			forwardInputState();
		});
	}

	function forwardInputState() {
		if (!isReady()) {
			return;
		}
		const input = activeInput();
		const { text, anchor: anchorOffset, caret: caretOffset } = getChatInputDisplayState(input);
		const anchor = toCodePoints(text, anchorOffset);
		const caret = toCodePoints(text, caretOffset);
		// A message starting with "!" goes to the global chat (see chat.js)
		const global = chat.isGlobal || input.value.trimStart().startsWith("!");
		const label = promptVisible() ? "Name" : (global ? "[G]" : "[L]");
		// The username form is always visible in the web chat, so keep it shown in game too
		const visible = promptVisible();
		player().setChatInputState(visible, document.activeElement === input, label, text, anchor, caret);
	}

	function focusInputNow() {
		const input = activeInput();
		if (input.disabled) {
			return;
		}
		input.focus({ preventScroll: true });
		scheduleForward();
	}

	function focusInput() {
		// Called from inside the player (Tab). Defer focus events until the
		// player has finished handling the key.
		setTimeout(focusInputNow);
	}

	function returnFocusToGame() {
		activeInput().blur();
		playerFrame.focus();
		playerFrame.contentWindow?.document.getElementById("canvas")?.focus();
	}

	chat.onMessageDisplayed = forwardMessage;
	chat.onMessagesCleared = () => {
		pendingMessages = [];
		if (isReady()) {
			player().clearChatMessages();
		}
	};

	for (const input of [chatInput, usernameInput]) {
		for (const type of ["input", "focus", "blur", "keyup", "select", "mouseup"]) {
			input.addEventListener(type, scheduleForward);
		}
		input.addEventListener("keydown", (event) => {
			if (event.defaultPrevented) {
				return;
			}
			if (event.key === "Escape" || event.key === "Tab") {
				event.preventDefault();
				returnFocusToGame();
				return;
			}
			if (handleChatKey(event)) {
				event.preventDefault();
				return;
			}
			// The caret moves after the default action of the key
			scheduleForward();
		});
		// In fullscreen the browser uses Escape to leave fullscreen. While typing,
		// Escape closes the chat instead (holding it still leaves fullscreen).
		// Keyboard lock only exists in Chromium browsers and only acts in fullscreen.
		input.addEventListener("focus", () => navigator.keyboard?.lock?.(["Escape"])?.catch(() => {}));
		input.addEventListener("blur", () => navigator.keyboard?.unlock?.());
	}

	// Same chat keys as the desktop in-game chat
	function handleChatKey(event) {
		if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
			return false;
		}
		switch (event.key) {
			case "ArrowUp":
				player()?.scrollChat?.(1);
				return true;
			case "ArrowDown":
				player()?.scrollChat?.(-1);
				return true;
			case "F8":
				player()?.toggleChatGlobalVisibility?.();
				return true;
			default:
				return false;
		}
	}
	document.addEventListener("selectionchange", () => {
		if (document.activeElement === chatInput || document.activeElement === usernameInput) {
			scheduleForward();
		}
	});

	// Username prompt shown/hidden, chat form shown/hidden
	const observeHidden = (element) =>
		new MutationObserver(scheduleForward).observe(element, { attributes: true, attributeFilter: ["hidden"] });
	observeHidden(usernamePrompt);
	observeHidden(chatForm);

	// Username errors are shown in the in-game chat log
	new MutationObserver(() => {
		const message = usernameError.textContent.trim();
		if (message && isReady()) {
			player().showChatInfo(message);
		}
	}).observe(usernameError, { childList: true, characterData: true, subtree: true });

	// Tab in the game opens the chat (handled by the player). Stop the
	// browser's own Tab focus navigation inside the player frame, otherwise it
	// can move focus elsewhere at the same time and the chat doesn't open.
	function blockTabNavigation() {
		const playerWindow = playerFrame?.contentWindow;
		if (!playerWindow || playerWindow.__chatTabBlocked) {
			return;
		}
		playerWindow.__chatTabBlocked = true;
		playerWindow.addEventListener("keydown", (event) => {
			if (event.key === "Tab") {
				event.preventDefault();
			}
		}, true);
	}

	function onPlayerReady() {
		blockTabNavigation();
		const queued = pendingMessages;
		pendingMessages = [];
		queued.forEach(forwardMessage);
		forwardInputState();
	}

	// Used by the game page's fullscreen button. The whole
	// game area goes fullscreen, not just the player frame: the browser won't
	// focus anything outside the fullscreen element, so with only the frame
	// fullscreen, Tab could not move the keyboard to the web chat input.
	const fullscreen = {
		enabled: document.fullscreenEnabled && !!fullscreenArea,
		isActive: () => !!fullscreenArea && document.fullscreenElement === fullscreenArea,
		toggle() {
			if (document.fullscreenElement) {
				return document.exitFullscreen();
			}
			return fullscreenArea.requestFullscreen();
		},
	};

	return { focusInput, focusInputNow, onPlayerReady, fullscreen };
}
