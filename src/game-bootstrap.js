import { getGameName } from "./url.js";
import { PlayerCountController } from "./player-count.js";
import { ChatController } from "./chat.js";
import { AuthController } from "./auth/index.js";
import { SaveDialogController } from "./save-dialog.js";
import { SpritePickerController } from "./sprites.js";
import { createMultiplayerApi, forwardChatMessage, forwardName } from "./multiplayer-api.js";
import { setupIntegratedChat } from "./integrated-chat.js";
import { setSystemImageStyles } from "./system-theme.js";

import { initPlayerIframe, whenPlayerReady } from "./game-player.js";
import { 
	downloadGameScreenshot, 
	createFullscreenApi, 
	setupScreenshotButton, 
	setupFullscreenButton 
} from "./game-actions.js";
import { setupAccountMenu, updateAccountMenu } from "./account-menu.js";
import { setupAuthDialogs } from "./account-dialogs.js";
import { updateAccountInfoDialog } from "./account-info.js";
import { setupBeforeUnloadGuard, reloadPage, startPlaytimeTracker } from "./game-lifecycle.js";

export function isIntegratedChatMode() {
	const params = new URLSearchParams(window.location.search);
	return params.has("integrated-chat");
}

function initIntegratedChat(playerFrame, chat) {
	const chatContainer = document.querySelector(".chat-container");

	if (!chatContainer || !playerFrame) {
		return;
	}

	const bridge = setupIntegratedChat({
		chat,
		playerFrame,
		elements: {
			chatContainer,
			chatForm: document.getElementById("chat-form"),
			chatInput: document.getElementById("chat-input"),
			usernamePrompt: document.getElementById("username-prompt"),
			usernameInput: document.getElementById("username-input"),
			usernameError: document.getElementById("username-error"),
			fullscreenArea: document.getElementById("game-main"),
		},
	});
	window.EasyRPGMultiplayer.focusChatInput = () => bridge.focusInput();
	window.EasyRPGMultiplayer.focusChatInputNow = () => bridge.focusInputNow();
	window.EasyRPGMultiplayer.fullscreen = bridge.fullscreen;
	whenPlayerReady(playerFrame, bridge.onPlayerReady);

	document.documentElement.style.setProperty('--player-width', '960px');
}

export async function initGamePage() {
	const gameId = getGameName();

	if (!gameId) {
		return;
	}

	const gameMain = document.getElementById("game-main");
	const integratedChatEnabled = isIntegratedChatMode();
	gameMain?.classList.toggle("integrated-chat", integratedChatEnabled);
	if (!integratedChatEnabled) {
		const playerActions = document.getElementById("game-player-actions");
		const chatHeaderActions = document.getElementById("chat-header-actions");
		const screenshotStatus = document.getElementById("game-screenshot-status");
		const chatHeader = document.querySelector(".chat-header");
		if (!playerActions || !chatHeaderActions || !screenshotStatus || !chatHeader) {
			throw new Error("The game action controls could not be moved into the chat header.");
		}
		chatHeaderActions.append(playerActions);
		chatHeader.append(screenshotStatus);
	}

	window.gameId = gameId;
	const mobileVersionLink = document.getElementById("mobile-version-link");
	if (mobileVersionLink) {
		const params = new URLSearchParams(window.location.search);
		params.set("game", gameId);
		mobileVersionLink.href = `/mobile-game.html?${params}`;
	}

	const playerFrame = document.getElementById("Player");

	const playerCount = new PlayerCountController({
		count: document.getElementById("player-count"),
		toggle: document.getElementById("player-count-toggle")
	}, {
		gameId,
		getMapPlayerCount: () => playerFrame?.contentWindow?.easyrpgPlayer?.getMapPlayerCount?.()
	});

	const chat = new ChatController({
		chatMessages: document.getElementById("chat-messages"),
		chatForm: document.getElementById("chat-form"),
		chatInput: document.getElementById("chat-input"),
		chatScopeToggle: document.getElementById("chat-scope-toggle"),
		showGlobalToggle: document.getElementById("show-global-toggle"),
		connectionStatus: document.getElementById("connection-status"),
		mapIdStatus: document.getElementById("map-id")
	}, (message, isGlobal) => {
		forwardChatMessage(playerFrame, message, auth.username, isGlobal);
	});

	let currentUsername = null;
	const sendNameToPlayer = () => {
		if (currentUsername) {
			forwardName(playerFrame, currentUsername);
		}
	};

	const auth = new AuthController({
		usernameForm: document.getElementById("username-form"),
		usernameInput: document.getElementById("username-input"),
		usernameSubmit: document.getElementById("username-submit"),
		usernameError: document.getElementById("username-error"),
		usernamePrompt: document.getElementById("username-prompt"),
		chatForm: document.getElementById("chat-form"),
		chatInput: document.getElementById("chat-input"),
		userInfoName: document.getElementById("user-info-name"),
		userInfoBadge: document.getElementById("user-info-badge"),
	}, (result) => {
		currentUsername = result.username ?? null;
		sendNameToPlayer();
		updateAccountMenu(auth);
	});

	const saveDialog = new SaveDialogController({
		dialog: document.getElementById("saveFileDialog"),
		uploadForm: document.getElementById("uploadSaveForm"),
		downloadForm: document.getElementById("downloadSaveForm"),
		uploadFile: document.getElementById("uploadSaveFile"),
		uploadSlot: document.getElementById("uploadSaveSlot"),
		downloadSlot: document.getElementById("downloadSaveSlot"),
		status: document.getElementById("saveFileStatus")
	});

	const spritePicker = new SpritePickerController({
		modal: document.getElementById("sprite-modal"),
		grid: document.getElementById("sprite-grid"),
		page: document.getElementById("sprite-page"),
		prev: document.getElementById("sprite-prev"),
		next: document.getElementById("sprite-next"),
		close: document.getElementById("sprite-close"),
		remove: document.getElementById("sprite-remove")
	}, () => playerFrame);

	window.openSaveFileManager = (id) => saveDialog.open(id ?? gameId);
	window.closeSaveFileManager = () => saveDialog.close();
	window.openSpritePicker = () => spritePicker.open(gameId, gameIndexReady);

	window.EasyRPGMultiplayer = createMultiplayerApi(chat, auth, {
		onSendMessage: (message, username, isGlobal) => {
			forwardChatMessage(playerFrame, message, username, isGlobal);
		}
	});
	window.EasyRPGMultiplayer.downloadScreenshot = () => downloadGameScreenshot(playerFrame, gameId);

	const fullscreenApi = createFullscreenApi(gameMain);
	window.EasyRPGMultiplayer.fullscreen = fullscreenApi;

	const screenshotButton = document.getElementById("game-screenshot-button");
	const screenshotStatus = document.getElementById("game-screenshot-status");
	setupScreenshotButton(screenshotButton, screenshotStatus, window.EasyRPGMultiplayer.downloadScreenshot);

	const fullscreenButton = document.getElementById("game-fullscreen-button");
	setupFullscreenButton(fullscreenButton, () => window.EasyRPGMultiplayer?.fullscreen);

	const setConnection = window.EasyRPGMultiplayer.setConnection.bind(window.EasyRPGMultiplayer);
	window.EasyRPGMultiplayer.setConnection = (connected) => {
		setConnection(connected);
	};

	setupAccountMenu(auth, updateAccountMenu);
	setupAuthDialogs(auth);

	window.updateAccountInfoDialog = updateAccountInfoDialog;
	window.reloadPage = reloadPage;

	setupBeforeUnloadGuard();

	const gameIndexReady = (async () => {
		try {
			const response = await fetch(`/games/${encodeURIComponent(gameId)}/index.json`);

			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}

			return await response.json();
		} catch (error) {
			console.warn("Could not load game index.json", error);
			return null;
		}
	})();

	if (playerFrame) {
		initPlayerIframe(playerFrame, gameId);
		whenPlayerReady(playerFrame, sendNameToPlayer);
		
		if (integratedChatEnabled) {
			initIntegratedChat(playerFrame, chat);
		}
	}

	auth.init().then(() => updateAccountMenu(auth));
	playerCount.start();
	startPlaytimeTracker(auth, gameId);

	gameIndexReady.then((index) => {
		const systemName = index?.cache?.system && Object.keys(index.cache.system)[0];
		if (systemName) {
			setSystemImageStyles(gameId, systemName);
		}
	});
}