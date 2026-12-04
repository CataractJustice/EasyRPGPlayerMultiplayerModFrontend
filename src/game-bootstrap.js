import { getGameName } from "./url.js";
import { PlayerCountController } from "./player-count.js";
import { ChatController } from "./chat.js";
import { getPlayerList, getFriendList } from "./api-players.js";
import { PLAYER_LIST_REFRESH_MS } from "./config.js";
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

	const chatMessages = document.getElementById("chat-messages");
	const playersList = document.getElementById("players-list");
	const friendsList = document.getElementById("friends-list");
	const playersModeToggle = document.getElementById("players-mode-toggle");
	let currentPlayersMode = "game";
	let currentMapId = null;

	function playerName(p) {
		return p?.name || p?.id || "Unknown";
	}

	function renderPlayerEntries(container, players, emptyLabel) {
		container.replaceChildren();
		if (!players.length) {
			const empty = document.createElement("div");
			empty.className = "players-list-empty";
			empty.textContent = emptyLabel;
			container.append(empty);
			return;
		}
		for (const p of players) {
			const row = document.createElement("div");
			row.className = "player-entry";
			row.dataset.accountId = p.id ?? "";
			const name = document.createElement("span");
			name.className = "player-entry-name";
			name.textContent = playerName(p);
			row.append(name);
			container.append(row);
		}
	}

	async function renderPlayers() {
		try {
			const players = await getPlayerList(currentPlayersMode, currentMapId, gameId);
			renderPlayerEntries(playersList, players, "No players");
		} catch (error) {
			console.warn("Could not load player list", error);
			renderPlayerEntries(playersList, [], "No players");
		}
	}

	async function renderFriends() {
		try {
			const friends = await getFriendList();
			renderPlayerEntries(friendsList, friends, "No friends");
		} catch (error) {
			console.warn("Could not load friend list", error);
			renderPlayerEntries(friendsList, [], "No friends");
		}
	}

	document.querySelectorAll(".chat-tab").forEach((tab) => {
		tab.addEventListener("click", () => {
			document.querySelectorAll(".chat-tab").forEach((t) => t.classList.remove("active"));
			tab.classList.add("active");
			const mode = tab.dataset.tab;
			chatMessages.hidden = mode !== "chat";
			document.getElementById("chat-form").hidden = mode !== "chat";
			playersList.hidden = mode !== "players";
			friendsList.hidden = mode !== "friends";
			playersModeToggle.hidden = mode !== "players";
			if (mode === "players") renderPlayers();
			if (mode === "friends") renderFriends();
		});
	});

	document.querySelectorAll(".players-mode").forEach((btn) => {
		btn.addEventListener("click", () => {
			document.querySelectorAll(".players-mode").forEach((b) => b.classList.remove("active"));
			btn.classList.add("active");
			currentPlayersMode = btn.dataset.mode;
			renderPlayers();
		});
	});

	// Keep the players list live while its tab is open.
	const playersRefreshTimer = setInterval(() => {
		if (!playersList.hidden) {
			renderPlayers();
		}
	}, PLAYER_LIST_REFRESH_MS);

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

	const setMapIdStatus = window.EasyRPGMultiplayer.setMapIdStatus.bind(window.EasyRPGMultiplayer);
	window.EasyRPGMultiplayer.setMapIdStatus = (id) => {
		currentMapId = id;
		setMapIdStatus(id);
		if (currentPlayersMode === "map" && !playersList.hidden) {
			renderPlayers();
		}
	};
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