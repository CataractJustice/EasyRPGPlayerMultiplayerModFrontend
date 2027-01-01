/**
 * Public API exposed on window.EasyRPGMultiplayer for the player iframe.
 *
 * External callers register callbacks; the chat/auth controllers consume them.
 */
import { fetchUsernameById } from "./api-users.js";
import { setSystemImageStyles } from "./system-theme.js";
import { getLanguage } from "./i18n.js";

export function createMultiplayerApi(chat, auth, options = {}) {
	let sendMessageCallback = options.onSendMessage || (() => {});
	let authResolvedCallback = options.onAuthResolved || (() => {});
	let guestUsernameCallback = options.onGuestUsername || (() => {});
	let syncRulesUpdateCallback = options.onSyncRulesUpdate || (() => {});

	return {
		setMapIdStatus(id, mapName) {
			chat.setMapId(id, mapName);
		},

		setConnection(status) {
			chat.setConnection(status);
			auth.setConnection(status);
		},

		setSendMessageCallback(callback) {
			if (typeof callback !== "function") {
				throw new TypeError("Send message callback must be a function.");
			}
			sendMessageCallback = callback;
		},

		setOnAuthResolvedCallback(callback) {
			if (typeof callback !== "function") {
				throw new TypeError("Auth resolved callback must be a function.");
			}
			authResolvedCallback = callback;
		},

		setOnGuestUsernameCallback(callback) {
			if (typeof callback !== "function") {
				throw new TypeError("Guest username callback must be a function.");
			}
			guestUsernameCallback = callback;
		},

		setOnSyncRulesUpdateCallback(callback) {
			if (typeof callback !== "function") {
				throw new TypeError("Sync-rules update callback must be a function.");
			}
			syncRulesUpdateCallback = callback;
		},

		receiveSyncRulesUpdate(update) {
			syncRulesUpdateCallback(update);
		},

		getUsername() {
			return auth.username;
		},

		isAuthenticated() {
			return auth.isAuthenticated;
		},

		getAuthToken() {
			return auth.authToken;
		},

		getAccountId() {
			return auth.accountId;
		},

		getAccountType() {
			return auth.accountType;
		},

		getGuestUuid() {
			return auth.guestUuid;
		},

		getRole() {
			return auth.role ?? 0;
		},

		getUsernameById(accountId) {
			return fetchUsernameById(accountId);
		},

		setChatScope(global) {
			chat.setScope(global);
		},

		isGlobalChatScope() {
			return chat.isGlobal ?? false;
		},

		setShowGlobalMessages(show) {
			chat.setShowGlobal(show);
		},

		receiveMessage(data) {
			chat.receiveMessage(data);
		},

		showSystemMessage(message) {
			chat.receiveSystemMessage(message);
		},

		clearMessages() {
			chat.clearMessages();
		},

		focusChatInput() {
			chat.focusInput();
		},

		// stretch: how the game draws window backgrounds (0 stretch, 1 tiled, 2 none)
		async setSystemTheme(systemName, stretch) {
			const gameId = window.gameId;
			if (!gameId) {
				console.warn("No gameId available for setSystemTheme");
				return;
			}
			await setSystemImageStyles(gameId, systemName, stretch);
		},

		getLanguage() {
			return getLanguage();
		}
	};
}

/**
 * Convenience function to forward a chat message to the player iframe.
 */
export function forwardChatMessage(playerFrame, message, username, isGlobal) {
	playerFrame.contentWindow?.easyrpgPlayer?.sendChatMessage?.(message, username, !!isGlobal);
}

/**
 * Convenience function to send the user name to the player iframe.
 *
 * No-ops until the player iframe has finished loading (its `easyrpgPlayer`
 * global is only available after the wasm runtime boots) and for empty names.
 */
export function forwardName(playerFrame, username) {
	if (typeof username !== "string" || username.length === 0) {
		return;
	}
	playerFrame.contentWindow?.easyrpgPlayer?.sendName?.(username);
}

/**
 * Convenience function to start tracking a player in the player iframe.
 *
 * @param {HTMLIFrameElement} playerFrame - The player iframe element
 * @param {string} userId - The user ID to track (64-bit integer as string)
 */
export function forwardStartTrackingPlayer(playerFrame, userId) {
	if (typeof userId !== "string" || userId.length === 0) {
		return;
	}
	playerFrame.contentWindow?.easyrpgPlayer?.startTrackingPlayer?.(userId);
}

/**
 * Convenience function to stop tracking a player in the player iframe.
 *
 * @param {HTMLIFrameElement} playerFrame - The player iframe element
 * @param {string} userId - The user ID to stop tracking (64-bit integer as string)
 */
export function forwardStopTrackingPlayer(playerFrame, userId) {
	if (typeof userId !== "string" || userId.length === 0) {
		return;
	}
	playerFrame.contentWindow?.easyrpgPlayer?.stopTrackingPlayer?.(userId);
}

/**
 * Convenience function to forward the active website language to the player iframe.
 *
 * @param {HTMLIFrameElement} playerFrame - The player iframe element
 * @param {string} lang - The language code (e.g. "en", "es", "ru")
 */
export function forwardLanguage(playerFrame, lang) {
	if (typeof lang !== "string" || lang.length === 0) {
		return;
	}
	playerFrame.contentWindow?.easyrpgPlayer?.setLanguage?.(lang);
}

/**
 * Convenience function to mute a player in the player iframe.
 *
 * @param {HTMLIFrameElement} playerFrame
 * @param {string} userId
 */
export function forwardMutePlayer(playerFrame, userId) {
	if (typeof userId !== "string" || userId.length === 0) {
		return;
	}
	playerFrame.contentWindow?.easyrpgPlayer?.mutePlayer?.(userId);
}

/**
 * Convenience function to unmute a player in the player iframe.
 *
 * @param {HTMLIFrameElement} playerFrame
 * @param {string} userId
 */
export function forwardUnmutePlayer(playerFrame, userId) {
	if (typeof userId !== "string" || userId.length === 0) {
		return;
	}
	playerFrame.contentWindow?.easyrpgPlayer?.unmutePlayer?.(userId);
}

/**
 * Convenience function to replace the muted players list in the player iframe.
 *
 * @param {HTMLIFrameElement} playerFrame
 * @param {Array<string>} userIds
 */
export function forwardSetMutedPlayers(playerFrame, userIds) {
	const csv = Array.isArray(userIds) ? userIds.filter(Boolean).join(",") : "";
	playerFrame.contentWindow?.easyrpgPlayer?.setMutedPlayers?.(csv);
}

/**
 * Convenience function to reconnect the player iframe's multiplayer connection
 * so it picks up updated credentials.
 *
 * @param {HTMLIFrameElement} playerFrame
 */
export function forwardReconnect(playerFrame) {
	playerFrame?.contentWindow?.easyrpgPlayer?.reconnect?.();
}
