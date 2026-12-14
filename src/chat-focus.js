/**
 * Tab only toggles the keyboard between the game and the web chat, it never walks
 * through the other elements of the page:
 *
 *  - Tab in the game focuses the chat input (the username input while the name
 *    prompt is showing).
 *  - Tab in the chat input or the username input gives the keyboard back to the game.
 *  - Tab with nothing focused (the page itself) goes to the chat.
 *
 * Shift+Tab does the same as Tab. While a dialog is open, Tab keeps its normal job
 * of moving through the dialog.
 *
 * With the in-game chat (?integrated-chat) the player itself reacts to Tab in the
 * game, so the game side is left to it (`integrated`).
 *
 * Cheap on purpose: nothing runs per frame, each keydown returns at once unless it is
 * a Tab, and the game only gets one call when the keyboard leaves it.
 */
export function setupChatFocusKeys({ playerFrame, elements, integrated = false }) {
	const { usernamePrompt, usernameInput } = elements;

	const isTab = (event) => event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey;
	const player = () => playerFrame?.contentWindow?.easyrpgPlayer;
	// The chat input can be replaced by a richer element, so it is looked up when needed
	const chatInput = () => document.getElementById("chat-input");
	const activeInput = () => (usernamePrompt && !usernamePrompt.hidden ? usernameInput : chatInput());
	const isChatInput = (element) => !!element && (element === chatInput() || element === usernameInput);
	const dialogOpen = () =>
		!!document.querySelector("dialog[open], .sprite-modal:not([hidden]), .screenshots-modal:not([hidden])");

	function focusChat() {
		const input = activeInput();
		// Not connected yet: there is nothing to focus, the key still must not wander
		if (!input || input.disabled) {
			return;
		}
		// The game gets no key releases once the keyboard has left it
		player()?.releaseGameKeys?.();
		input.focus({ preventScroll: true });
	}

	function focusGame() {
		document.activeElement?.blur?.();
		playerFrame?.focus();
		playerFrame?.contentWindow?.document.getElementById("canvas")?.focus();
	}

	// Tab inside the game
	function onGameKeyDown(event) {
		if (!isTab(event)) {
			return;
		}
		event.preventDefault();
		if (!event.repeat) {
			focusChat();
		}
	}

	// Tab on the page. After the chat input's own handlers (bubbling), so they can claim the key
	// first (the emoji suggestions use Tab).
	function onPageKeyDown(event) {
		if (!isTab(event) || event.defaultPrevented) {
			return;
		}
		const target = document.activeElement;
		if (isChatInput(target)) {
			event.preventDefault();
			if (!event.repeat) {
				focusGame();
			}
		} else if ((target === document.body || target === playerFrame) && !dialogOpen()) {
			event.preventDefault();
			if (!event.repeat) {
				focusChat();
			}
		}
	}

	document.addEventListener("keydown", onPageKeyDown);

	let attached = false;
	return {
		// Call once the player is running
		onPlayerReady() {
			const playerWindow = playerFrame?.contentWindow;
			if (integrated || !playerWindow || attached) {
				return;
			}
			attached = true;
			// Capture: before the browser moves its focus to the next element
			playerWindow.addEventListener("keydown", onGameKeyDown, true);
		},
	};
}
