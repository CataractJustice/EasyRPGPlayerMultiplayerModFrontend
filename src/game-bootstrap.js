import { getGameName } from "./url.js";
import { ChatController } from "./chat.js";
import { handleChatCommand } from "./commands/index.js";
import {
	PLAYER_SCALE_MIN,
	PLAYER_SCALE_MAX,
	getPlayerScale,
	savePlayerScale,
	playerWidthCss,
	playerHeightCss,
} from "./config.js";
import {
	getPlayerList,
	getFriends,
	sendFriendRequest,
	respondFriendRequest,
	removeFriend
} from "./api-players.js";
import { fetchBans, unbanPlayer } from "./api-bans.js";
import { fetchServerSyncRules } from "./api-sync-rules.js";
import { getMutes, addMute, removeMute } from "./api-mutes.js";
import { BanDialogController } from "./ban-dialog.js";
import { PLAYER_LIST_REFRESH_MS } from "./config.js";
import { AuthController } from "./auth/index.js";
import { SaveDialogController } from "./save-dialog.js";
import { SpritePickerController } from "./sprites.js";
import { SpriteGuide } from "./sprite-guide.js";
import { SpriteFrameEditor } from "./sprite-frame-editor.js";
import { FrameSetStore } from "./frame-sets.js";
import { SpriteOverridesController } from "./sprite-overrides.js";
import { setShareTargets } from "./sprite-share.js";
import { setSpriteEmojiSource } from "./sprite-emojis.js";
import { loadCharsetCatalog } from "./charset-catalog.js";
import { AccountSpriteSync } from "./account-sync.js";
import { ScreenshotsController } from "./screenshots.js";
import { ScreenshotPreviewController } from "./screenshot-preview.js";
import { ScreenshotViewerController } from "./screenshot-viewer.js";
import {
	createMultiplayerApi,
	forwardChatMessage,
	forwardLanguage,
	forwardMutePlayer,
	forwardName,
	forwardReconnect,
	forwardSetMutedPlayers,
	forwardStartTrackingPlayer,
	forwardStopTrackingPlayer,
	forwardUnmutePlayer
} from "./multiplayer-api.js";
import { setupIntegratedChat } from "./integrated-chat.js";
import { setupChatFocusKeys } from "./chat-focus.js";
import { setSystemImageStyles } from "./system-theme.js";
import { getMapLocationsByGameId } from "./map-names.js";

import { initPlayerIframe, whenPlayerReady } from "./game-player.js";
import { 
	captureGameScreenshot,
	downloadGameScreenshot, 
	uploadCapturedFrame,
	createFullscreenApi, 
	setupScreenshotButton, 
	setupFullscreenButton
} from "./game-actions.js";
import { setupAccountMenu, updateAccountMenu } from "./account-menu.js";
import { setupAuthDialogs } from "./account-dialogs.js";
import { updateAccountInfoDialog } from "./account-info.js";
import { setupBeforeUnloadGuard, reloadPage, startPlaytimeTracker } from "./game-lifecycle.js";
import { initI18n, t, applyTranslations, onLanguageChange, getLanguage, setLanguage } from "./i18n.js";
import { setupLanguageSelector } from "./language-selector.js";
import { setupVolumeControl } from "./volume-control.js";
import { setupChatSystemStyle } from "./chat-system-style.js";
import { setupChatGrouping } from "./chat-grouping.js";
import {
	applySyncRulesToPlayer,
	loadSyncRules,
	normalizeSyncRules,
	saveSyncRules,
} from "./sync-rules.js";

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
			commandSuggestions: document.getElementById("command-suggestions"),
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

	applyPlayerScale(getPlayerScale());
}

/**
 * Apply the player scale to the document's CSS variables.
 * Integrated chat mode keeps the player width fixed at 960px; only the
 * height follows the scale. Otherwise both width and height scale.
 * The system border frame scales by the same factor as the player, so
 * --system-border-scale always equals the player scale.
 */
function applyPlayerScale(scale) {
	if (isIntegratedChatMode()) {
		document.documentElement.style.setProperty("--player-width", `${480 * scale}px`);
	} else {
		document.documentElement.style.setProperty("--player-width", playerWidthCss(scale));
	}
	document.documentElement.style.setProperty("--player-height", playerHeightCss(scale));
	document.documentElement.style.setProperty("--system-border-scale", String(scale));
}

export async function initGamePage() {
	await initI18n();
	setupLanguageSelector();

	applyPlayerScale(getPlayerScale());

	const gameId = getGameName();

	if (!gameId) {
		return;
	}

	const gameMain = document.getElementById("game-main");
	const integratedChatEnabled = isIntegratedChatMode();
	gameMain?.classList.toggle("integrated-chat", integratedChatEnabled);
	if (integratedChatEnabled) {
		document.documentElement.style.setProperty("--chat-width", "0px");
	}
	if (!integratedChatEnabled) {
		const playerActions = document.getElementById("game-player-actions");
		const chatHeaderActions = document.getElementById("chat-header-actions");
		const chatHeader = document.querySelector(".chat-header");
		if (!playerActions || !chatHeaderActions || !chatHeader) {
			throw new Error(t("error.gameControlsMoved"));
		}
		chatHeaderActions.append(playerActions);
	}

	window.gameId = gameId;
	const mobileVersionLink = document.getElementById("mobile-version-link");
	if (mobileVersionLink) {
		const params = new URLSearchParams(window.location.search);
		params.set("game", gameId);
		mobileVersionLink.href = `/mobile-game.html?${params}`;
	}

	const playerFrame = document.getElementById("Player");

	const chat = new ChatController({
		chatMessages: document.getElementById("chat-messages"),
		chatForm: document.getElementById("chat-form"),
		chatInput: document.getElementById("chat-input"),
		chatScopeToggle: document.getElementById("chat-scope-toggle"),
		showGlobalToggle: document.getElementById("show-global-toggle"),
		connectionStatus: document.getElementById("connection-status"),
		mapIdStatus: document.getElementById("map-id"),
		emojiToggle: document.getElementById("chat-emoji-toggle"),
		emojiPicker: document.getElementById("emoji-picker"),
		emojiSearch: document.getElementById("emoji-search"),
		commandSuggestions: document.getElementById("command-suggestions"),
		chatAttachment: document.getElementById("chat-attachment"),
		chatAttachmentImage: document.getElementById("chat-attachment-image"),
		chatAttachmentRemove: document.getElementById("chat-attachment-remove"),
		chatReply: document.getElementById("chat-reply"),
		chatReplyLabel: document.getElementById("chat-reply-label"),
		chatReplyCancel: document.getElementById("chat-reply-cancel"),
		jumpToPresent: document.getElementById("chat-jump-present"),
	}, (message, isGlobal) => {
		forwardChatMessage(playerFrame, message, auth.username, isGlobal);
	}, {
		richInput: true,
		enableEmojis: !integratedChatEnabled,
		defaultGlobal: !integratedChatEnabled,
	});

	let latestServerSyncRulesUpdatedAt = 0;
	let requiredServerSyncRulesUpdatedAt = 0;
	let pendingServerSyncRules = null;
	let pendingLocalSyncRules = null;
	let playerMapStarted = false;
	let initialSyncRulesApplied = false;
	const serverSyncRulesPromise = fetchServerSyncRules(gameId).catch((error) => {
		console.warn("Could not load server sync rules", error);
		chat.receiveSystemMessage(`Could not load server sync rules: ${error.message}`);
		return null;
	});

	function applyServerSyncRules(envelope, player) {
		if (!envelope?.rules || envelope.updatedAt < latestServerSyncRulesUpdatedAt ||
			envelope.updatedAt < requiredServerSyncRulesUpdatedAt) {
			return false;
		}
		const rules = normalizeSyncRules(envelope.rules, gameId);
		applySyncRulesToPlayer(player, rules, { setEnabled: true });
		saveSyncRules(gameId, rules);
		latestServerSyncRulesUpdatedAt = envelope.updatedAt;
		pendingServerSyncRules = envelope;
		return true;
	}

	function applyPendingInitialSyncRules(player) {
		if (!player || !playerMapStarted || initialSyncRulesApplied) {
			return false;
		}
		if (pendingServerSyncRules?.rules) {
			if (applyServerSyncRules(pendingServerSyncRules, player)) {
				initialSyncRulesApplied = true;
				pendingLocalSyncRules = null;
				return true;
			}
			return false;
		}
		if (pendingLocalSyncRules) {
			const rules = applySyncRulesToPlayer(player, pendingLocalSyncRules);
			saveSyncRules(gameId, rules);
			pendingLocalSyncRules = null;
			initialSyncRulesApplied = true;
			return true;
		}
		return false;
	}

	async function receiveServerSyncRulesUpdate(rawUpdate) {
		try {
			const update = typeof rawUpdate === "string" ? JSON.parse(rawUpdate) : rawUpdate;
			if (!Number.isSafeInteger(update?.updatedAt) || update.updatedAt < 1) {
				throw new Error("The server sent an invalid sync-rules update.");
			}
			if (update.updatedAt <= Math.max(
				latestServerSyncRulesUpdatedAt,
				requiredServerSyncRulesUpdatedAt
			)) {
				return;
			}
			requiredServerSyncRulesUpdatedAt = update.updatedAt;
			const envelope = await fetchServerSyncRules(gameId);
			if (!envelope.rules || envelope.updatedAt < update.updatedAt) {
				throw new Error("The server returned an older sync-rules configuration.");
			}
			if (!pendingServerSyncRules || envelope.updatedAt >= pendingServerSyncRules.updatedAt) {
				pendingServerSyncRules = envelope;
			}
			const player = playerFrame?.contentWindow?.easyrpgPlayer;
			if (player && playerMapStarted && applyServerSyncRules(envelope, player)) {
				initialSyncRulesApplied = true;
				pendingLocalSyncRules = null;
			}
		} catch (error) {
			console.error("Could not refresh server sync rules:", error);
			chat.receiveSystemMessage(`Could not refresh server sync rules: ${error.message}`);
		}
	}

const chatMessages = document.getElementById("chat-messages");
const playersList = document.getElementById("players-list");
const friendsList = document.getElementById("friends-list");
const playersModeToggle = document.getElementById("players-mode-toggle");
const friendsModeToggle = document.getElementById("friends-mode-toggle");
let currentPlayersMode = "game";
let currentFriendsMode = "friends";
let currentMapId = null;
let friendsData = { friends: [], outgoing: [], incoming: [] };
let lastKnownPlayers = [];
let bannedAccountIds = new Set();
let mutedPlayers = [];
let mutedAccountIds = new Set();

// Track which players are currently being tracked
const trackedPlayers = new Set();

	const currentAccountId = () => window.EasyRPGMultiplayer?.getAccountId?.() ?? null;

	// Your own account is always shown first in every list.
	function sortSelfFirst(list, selfId) {
		if (selfId == null) return list;
		const self = String(selfId);
		return [...list].sort((a, b) => {
			const aSelf = String(a.id) === self;
			const bSelf = String(b.id) === self;
			if (aSelf !== bSelf) return aSelf ? -1 : 1;
			return 0;
		});
	}

	// A titled count header shown at the top of a list, before its entries.
	function makeCountHeader(title, value) {
		const header = document.createElement("div");
		header.className = "players-list-count";
		const label = document.createElement("span");
		label.className = "players-list-count-title";
		label.textContent = title;
		const number = document.createElement("span");
		number.className = "players-list-count-value";
		number.textContent = String(value);
		header.append(label, number);
		return header;
	}

	function playerName(p) {
		return p?.name || p?.id || t("player.unknown");
	}

	function accountTypeLabel(accountType) {
		return accountType === "registered" ? t("player.type.registered") : t("player.type.guest");
	}

	function friendState(accountId) {
		if (!accountId) return "none";
		const id = String(accountId);
		if (friendsData.friends.some((f) => String(f.id) === id)) return "friend";
		if (friendsData.outgoing.some((f) => String(f.id) === id)) return "outgoing";
		if (friendsData.incoming.some((f) => String(f.id) === id)) return "incoming";
		return "none";
	}

	async function refreshFriends() {
		try {
			friendsData = await getFriends();
		} catch (error) {
			console.warn("Could not load friends", error);
			friendsData = { friends: [], outgoing: [], incoming: [] };
		}
	}

	function sortOnlineFirst(list) {
		return [...list].sort((a, b) => {
			if (!!a.online !== !!b.online) return a.online ? -1 : 1;
			return String(a.name ?? "").localeCompare(String(b.name ?? ""));
		});
	}

	function makeButton(label, className, onClick) {
		const button = document.createElement("button");
		button.type = "button";
		button.className = `player-action ${className}`;
		button.textContent = label;
		button.addEventListener("click", onClick);
		return button;
	}

	function makeTeleportButton(playerId) {
		return makeButton(t("player.teleport"), "player-action--teleport", () => {
			handleChatCommand(`/tp ${String(playerId)}`, {
				showMessage: (line) => chat.receiveSystemMessage(line),
				getPlayer: () => playerFrame.contentWindow?.easyrpgPlayer,
				gameId,
			});
		});
	}

	function makeTrackingButton(playerId, onToggle) {
		const isTracked = trackedPlayers.has(playerId);
		const button = document.createElement("button");
		button.type = "button";
		button.className = `player-action player-action--track ${isTracked ? "player-action--tracked" : ""}`;
		button.textContent = isTracked ? t("player.tracking") : t("player.track");
		button.setAttribute("aria-pressed", String(isTracked));
		button.addEventListener("click", () => onToggle(playerId, button));
		return button;
	}

function makeBadge(accountType) {
	const badge = document.createElement("span");
	badge.className = `player-badge ${accountType === "registered" ? "player-badge--auth" : "player-badge--guest"}`;
	badge.textContent = accountTypeLabel(accountType);
	return badge;
}

function makePlayerNameElement(entry) {
	const id = String(entry.id ?? "");
	if (id.startsWith("conn-")) {
		// Anonymous connections have no persistent account to link to.
		const name = document.createElement("span");
		name.className = "player-entry-name";
		name.textContent = playerName(entry);
		return name;
	}
	const link = document.createElement("a");
	link.className = "player-entry-name";
	link.href = `/account/${encodeURIComponent(id)}`;
	link.target = "_blank";
	link.rel = "noopener noreferrer";
	link.textContent = playerName(entry);
	return link;
}

	function makeOnlineDot(online) {
		const dot = document.createElement("span");
		dot.className = `player-online-dot ${online ? "player-online-dot--on" : "player-online-dot--off"}`;
		dot.title = online ? t("player.online") : t("player.offline");
		return dot;
	}

	function emptyRowElement(label) {
		const empty = document.createElement("div");
		empty.className = "players-list-empty";
		empty.textContent = label;
		return empty;
	}

	function runFriendAction(action) {
		return (async () => {
			try {
				await action();
			} catch (error) {
				console.warn("Friend action failed", error);
			}
			await refreshFriends();
			if (!friendsList.hidden) renderFriends();
			if (!playersList.hidden) renderPlayers();
		})();
	}

	function buildPlayerRow(player, selfId) {
		const row = document.createElement("div");
		row.className = "player-entry";
		row.dataset.accountId = player.id ?? "";

		row.append(makeOnlineDot(true));

		row.append(makePlayerNameElement(player), makeBadge(player.accountType));

		const isSelf = selfId != null && String(player.id) === String(selfId);
		if (isSelf) {
			const you = document.createElement("span");
			you.className = "player-you";
			you.textContent = t("player.you");
			row.append(you);
			return row;
		}

		// Anonymous connections (conn-...) have no persistent account and
		// cannot be friended.
		const canFriend = !String(player.id).startsWith("conn-");
		const state = canFriend ? friendState(player.id) : "none";
		const actions = document.createElement("span");
		actions.className = "player-actions";

		// Tracking button (for all other players)
		const playerId = String(player.id);
		actions.append(makeTrackingButton(playerId, (id, button) => {
			const isNowTracked = !trackedPlayers.has(id);
			if (isNowTracked) {
				trackedPlayers.add(id);
				forwardStartTrackingPlayer(playerFrame, id);
				button.textContent = t("player.tracking");
				button.classList.add("player-action--tracked");
				button.setAttribute("aria-pressed", "true");
			} else {
				trackedPlayers.delete(id);
				forwardStopTrackingPlayer(playerFrame, id);
				button.textContent = t("player.track");
				button.classList.remove("player-action--tracked");
				button.setAttribute("aria-pressed", "false");
			}
		}));

		if (!canFriend) {
			// no friend actions
		} else if (state === "none") {
			actions.append(makeButton(t("player.addFriend"), "player-action--add", () =>
				runFriendAction(() => sendFriendRequest(player.id))
			));
		} else if (state === "outgoing") {
			actions.append(makeButton(t("player.cancel"), "player-action--cancel", () =>
				runFriendAction(() => removeFriend(player.id))
			));
		} else if (state === "incoming") {
			actions.append(makeButton(t("player.accept"), "player-action--accept", () =>
				runFriendAction(() => respondFriendRequest(player.id, true))
			));
			actions.append(makeButton(t("player.decline"), "player-action--cancel", () =>
				runFriendAction(() => respondFriendRequest(player.id, false))
			));
		} else {
			actions.append(makeTeleportButton(player.id));
			actions.append(makeButton(t("player.unfriend"), "player-action--cancel", () =>
				runFriendAction(() => removeFriend(player.id))
			));
		}

		if (canFriend) {
			actions.append(makeMuteActionButton(player));
		}

		if (isModerator()) {
			actions.append(makeBanActionButton(player));
		}

		row.append(actions);
		return row;
	}

	function buildFriendRow(friend) {
		const row = document.createElement("div");
		row.className = "player-entry";
		row.dataset.accountId = friend.id ?? "";

		row.append(makeOnlineDot(!!friend.online));

		row.append(makePlayerNameElement(friend), makeBadge(friend.accountType));

		const isSelf = currentAccountId() != null && String(friend.id) === String(currentAccountId());
		const actions = document.createElement("span");
		actions.className = "player-actions";

		// A friend can be playing several games at once (gameIds); older servers send only gameId
		const friendInThisGame = Array.isArray(friend.gameIds)
			? friend.gameIds.includes(gameId)
			: friend.gameId === gameId;
		if (!isSelf && currentFriendsMode === "friends" && friend.online && friendInThisGame) {
			actions.append(makeTeleportButton(friend.id));
		}

		// Tracking button (for all other players)
		if (!isSelf) {
			const friendId = String(friend.id);
			actions.append(makeTrackingButton(friendId, (id, button) => {
				const isNowTracked = !trackedPlayers.has(id);
				if (isNowTracked) {
					trackedPlayers.add(id);
					forwardStartTrackingPlayer(playerFrame, id);
					button.textContent = t("player.tracking");
					button.classList.add("player-action--tracked");
					button.setAttribute("aria-pressed", "true");
				} else {
					trackedPlayers.delete(id);
					forwardStopTrackingPlayer(playerFrame, id);
					button.textContent = t("player.track");
					button.classList.remove("player-action--tracked");
					button.setAttribute("aria-pressed", "false");
				}
			}));
		}

		if (currentFriendsMode === "incoming") {
			actions.append(makeButton(t("player.accept"), "player-action--accept", () =>
				runFriendAction(() => respondFriendRequest(friend.id, true))
			));
			actions.append(makeButton(t("player.decline"), "player-action--cancel", () =>
				runFriendAction(() => respondFriendRequest(friend.id, false))
			));
		} else if (currentFriendsMode === "outgoing") {
			actions.append(makeButton(t("player.cancel"), "player-action--cancel", () =>
				runFriendAction(() => removeFriend(friend.id))
			));
		} else {
			actions.append(makeButton(t("player.unfriend"), "player-action--cancel", () =>
				runFriendAction(() => removeFriend(friend.id))
			));
		}

		if (!isSelf) {
			actions.append(makeMuteActionButton(friend));
		}

		if (isModerator() && !isSelf) {
			actions.append(makeBanActionButton(friend));
		}

		row.append(actions);
		return row;
	}

	async function renderPlayers() {
		let players = [];
		try {
			players = await getPlayerList(currentPlayersMode, currentMapId, gameId);
			lastKnownPlayers = players;
		} catch (error) {
			console.warn("Could not load player list", error);
		}

		const selfId = currentAccountId();
		const countTitle = currentPlayersMode === "map"
			? t("players.title.map")
			: t("players.title.game");

		playersList.replaceChildren();
		playersList.append(makeCountHeader(countTitle, players.length));

		if (!players.length) {
			playersList.append(emptyRowElement(t("players.empty")));
			return;
		}

		for (const player of sortSelfFirst(players, selfId)) {
			playersList.append(buildPlayerRow(player, selfId));
		}
	}

	function buildMutedRow(entry) {
		const row = document.createElement("div");
		row.className = "player-entry";
		row.dataset.accountId = entry.id ?? "";

		row.append(makePlayerNameElement(entry), makeBadge(entry.accountType));

		const actions = document.createElement("span");
		actions.className = "player-actions";
		actions.append(makeMuteActionButton(entry));
		row.append(actions);
		return row;
	}

	function renderFriends() {
		if (currentFriendsMode === "muted") {
			friendsList.replaceChildren();
			friendsList.append(makeCountHeader(t("mute.title"), mutedPlayers.length));
			if (!mutedPlayers.length) {
				friendsList.append(emptyRowElement(t("mute.empty")));
				return;
			}
			for (const entry of mutedPlayers) {
				friendsList.append(buildMutedRow(entry));
			}
			return;
		}

		const list = currentFriendsMode === "outgoing"
			? friendsData.outgoing
			: currentFriendsMode === "incoming"
				? friendsData.incoming
				: friendsData.friends;

		const selfId = currentAccountId();
		const sorted = sortSelfFirst(sortOnlineFirst(list), selfId);

		friendsList.replaceChildren();

		// Accepted friends are split into online and offline sections, each
		// with its own titled count.
		if (currentFriendsMode === "friends") {
			if (!sorted.length) {
				friendsList.append(emptyRowElement(t("friends.empty")));
				return;
			}
			const online = sorted.filter((f) => f.online);
			const offline = sorted.filter((f) => !f.online);
			friendsList.append(makeCountHeader(t("friends.title.online"), online.length));
			for (const friend of online) {
				friendsList.append(buildFriendRow(friend));
			}
			friendsList.append(makeCountHeader(t("friends.title.offline"), offline.length));
			for (const friend of offline) {
				friendsList.append(buildFriendRow(friend));
			}
			return;
		}

		const countTitle = currentFriendsMode === "outgoing"
			? t("friends.title.outgoing")
			: t("friends.title.incoming");

		friendsList.append(makeCountHeader(countTitle, sorted.length));

		if (!sorted.length) {
			friendsList.append(emptyRowElement(
				currentFriendsMode === "outgoing"
					? t("friends.empty.outgoing")
					: t("friends.empty.incoming"
			)));
			return;
		}

		for (const friend of sorted) {
			friendsList.append(buildFriendRow(friend));
		}
	}

	async function refreshPlayers() {
		await refreshFriends();
		await renderPlayers();
	}

	async function refreshFriendsAndRender() {
		await Promise.all([refreshFriends(), refreshMutes()]);
		renderFriends();
	}

	document.querySelectorAll(".chat-tab").forEach((tab) => {
		tab.addEventListener("click", () => {
			document.querySelectorAll(".chat-tab").forEach((t) => t.classList.remove("active"));
			tab.classList.add("active");
			const mode = tab.dataset.tab;
			chatMessages.hidden = mode !== "chat";
			document.getElementById("chat-form").hidden = mode !== "chat";
			if (mode !== "chat") {
				chat.closeEmojiPopups();
			}
			playersList.hidden = mode !== "players";
			friendsList.hidden = mode !== "friends";
			playersModeToggle.hidden = mode !== "players";
			friendsModeToggle.hidden = mode !== "friends";
			if (mode === "players") refreshPlayers();
			if (mode === "friends") refreshFriendsAndRender();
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

	document.querySelectorAll(".friends-mode").forEach((btn) => {
		btn.addEventListener("click", () => {
			document.querySelectorAll(".friends-mode").forEach((b) => b.classList.remove("active"));
			btn.classList.add("active");
			currentFriendsMode = btn.dataset.friendsMode;
			renderFriends();
		});
	});

	// Keep the players and friends lists live while their tabs are open.
	setInterval(() => {
		if (!playersList.hidden) refreshPlayers();
	}, PLAYER_LIST_REFRESH_MS);
	setInterval(() => {
		if (!friendsList.hidden) refreshFriendsAndRender();
	}, PLAYER_LIST_REFRESH_MS);

	let currentUsername = null;
	const sendNameToPlayer = () => {
		if (currentUsername) {
			forwardName(playerFrame, currentUsername);
		}
	};

	const isModerator = () => (auth.role ?? 0) >= 1;

	async function refreshBans() {
		if (!isModerator()) {
			bannedAccountIds = new Set();
			return;
		}
		try {
			const { accounts } = await fetchBans();
			bannedAccountIds = new Set(accounts.map((a) => String(a.accountId)));
		} catch (error) {
			console.warn("Could not load ban list", error);
		}
	}

	function syncMutesToPlayer() {
		forwardSetMutedPlayers(playerFrame, Array.from(mutedAccountIds));
	}

	async function refreshMutes() {
		if (!auth.isAuthenticated) {
			mutedPlayers = [];
			mutedAccountIds = new Set();
			syncMutesToPlayer();
			chat.refreshMuteButtons();
			return;
		}
		try {
			mutedPlayers = await getMutes();
			mutedAccountIds = new Set(mutedPlayers.map((entry) => String(entry.id)));
		} catch (error) {
			console.warn("Could not load mute list", error);
			mutedPlayers = [];
			mutedAccountIds = new Set();
		}
		syncMutesToPlayer();
		chat.refreshMuteButtons();
	}

	async function toggleMutePlayer(target) {
		const idStr = target?.accountId != null ? String(target.accountId).trim() : "";
		if (!idStr || idStr === "0" || idStr.startsWith("conn-")) {
			return;
		}
		const willMute = !mutedAccountIds.has(idStr);
		const existing = mutedPlayers.find((entry) => String(entry.id) === idStr);
		const displayName = target.username || existing?.name || idStr;
		if (auth.isAuthenticated) {
			try {
				if (willMute) {
					await addMute(idStr);
				} else {
					await removeMute(idStr);
				}
			} catch (error) {
				console.warn("Mute toggle failed", error);
				chat.receiveSystemMessage(t("mute.error"));
				return;
			}
		}
		if (willMute) {
			mutedAccountIds.add(idStr);
			if (!existing) {
				mutedPlayers.unshift({
					id: idStr,
					name: target.username || null,
					accountType: null,
					mutedAt: Date.now()
				});
			}
			forwardMutePlayer(playerFrame, idStr);
			chat.receiveSystemMessage(t("mute.mutedSuccess", { name: displayName }));
		} else {
			mutedAccountIds.delete(idStr);
			mutedPlayers = mutedPlayers.filter((entry) => String(entry.id) !== idStr);
			forwardUnmutePlayer(playerFrame, idStr);
			chat.receiveSystemMessage(t("mute.unmutedSuccess", { name: displayName }));
		}
		chat.refreshMuteButtons();
		if (!playersList.hidden) renderPlayers();
		if (!friendsList.hidden) renderFriends();
	}

	function makeMuteActionButton(entry) {
		const idStr = entry?.id != null ? String(entry.id) : "";
		const isMuted = idStr && mutedAccountIds.has(idStr);
		const button = makeButton(
			isMuted ? t("mute.unmute") : t("mute.button"),
			isMuted ? "player-action--unmute" : "player-action--mute",
			() => toggleMutePlayer({
				accountId: idStr,
				username: entry.name || entry.username || null
			})
		);
		button.setAttribute("aria-pressed", String(Boolean(isMuted)));
		return button;
	}

	function openBanForTarget(target) {
		if (!isModerator()) {
			return;
		}
		banDialog.open({
			...target,
			game: gameId
		});
	}

	function makeBanActionButton(entry) {
		const idStr = entry?.id != null ? String(entry.id) : "";
		const isConn = idStr.startsWith("conn-");
		const isBanned = !isConn && idStr && bannedAccountIds.has(idStr);
		if (isBanned) {
			return makeButton(t("ban.unban"), "player-action--unban", async () => {
				try {
					await unbanPlayer({ accountId: idStr });
					await refreshBans();
					if (!playersList.hidden) renderPlayers();
					if (!friendsList.hidden) renderFriends();
					chat.receiveSystemMessage(t("ban.unbanSuccess", { name: playerName(entry) }));
				} catch (error) {
					console.warn("Unban failed", error);
				}
			});
		}
		return makeButton(t("ban.button"), "player-action--ban", () => {
			openBanForTarget({
				accountId: isConn ? null : (idStr || null),
				connectionId: isConn ? Number(idStr.slice(5)) : null,
				username: entry?.name || null
			});
		});
	}

	let lastCredentialKey = null;
	const auth = new AuthController({
		usernameForm: document.getElementById("username-form"),
		usernameInput: document.getElementById("username-input"),
		usernameSubmit: document.getElementById("username-submit"),
		usernameError: document.getElementById("username-error"),
		usernamePrompt: document.getElementById("username-prompt"),
		chatForm: document.getElementById("chat-form"),
		chatInput: document.getElementById("chat-input"),
	}, (result) => {
		const credentialKey = `${result.accountId ?? ""}:${auth.authToken ?? ""}`;
		const credentialsChanged = credentialKey !== lastCredentialKey;
		lastCredentialKey = credentialKey;
		if (credentialsChanged) {
			forwardReconnect(playerFrame);
		}
		currentUsername = result.username ?? null;
		sendNameToPlayer();
		updateAccountMenu(auth);
		const mod = (result.role ?? 0) >= 1;
		chat.setModeration({
			enabled: mod,
			selfUsername: currentUsername,
			selfAccountId: result.accountId ?? null,
			onBan: (authorTarget) => {
				let accountId = authorTarget.accountId;
				let connectionId = null;
				if (!accountId && authorTarget.username) {
					const match = lastKnownPlayers.find((p) => p.name === authorTarget.username);
					if (match?.id) {
						const idStr = String(match.id);
						if (idStr.startsWith("conn-")) {
							connectionId = Number(idStr.slice(5));
						} else {
							accountId = idStr;
						}
					}
				}
				openBanForTarget({
					accountId,
					connectionId,
					username: authorTarget.username
				});
			}
		});
		refreshBans().then(() => {
			if (!playersList.hidden) renderPlayers();
			if (!friendsList.hidden) renderFriends();
		});
		refreshMutes().then(() => {
			if (!playersList.hidden) renderPlayers();
			if (!friendsList.hidden) renderFriends();
		});
	});

	chat.setMuting({
		isMuted: (accountId) => mutedAccountIds.has(String(accountId)),
		onToggleMute: (target) => toggleMutePlayer(target)
	});

	const banDialog = new BanDialogController({
		dialog: document.getElementById("ban-dialog"),
		form: document.getElementById("ban-form"),
		targetLabel: document.getElementById("ban-target-name"),
		reasonInput: document.getElementById("ban-reason"),
		durationSelect: document.getElementById("ban-duration"),
		ipCheckbox: document.getElementById("ban-by-ip"),
		errorElement: document.getElementById("ban-error"),
		submitButton: document.getElementById("ban-submit")
	}, async (target) => {
		await refreshBans();
		if (!playersList.hidden) renderPlayers();
		if (!friendsList.hidden) renderFriends();
		chat.receiveSystemMessage(t("ban.success", { name: target.username || target.accountId || t("player.unknown") }));
	});
	window.closeBanDialog = () => banDialog.close();

	const saveDialog = new SaveDialogController({
		dialog: document.getElementById("saveFileDialog"),
		list: document.getElementById("saveFileList"),
		status: document.getElementById("saveFileStatus"),
		fileInput: document.getElementById("saveFileInput")
	}, () => document.getElementById("Player")?.contentWindow?.easyrpgPlayer?.FS ?? null);

	// The saved frame sets and sprite overrides are kept in the player's account too: they are sent
	// and fetched once the account is known (see auth.init below)
	const spriteSync = new AccountSpriteSync(gameId);
	const frameSetStore = new FrameSetStore(gameId);
	frameSetStore.syncWith(spriteSync);

	const spritePicker = new SpritePickerController({
		modal: document.getElementById("sprite-modal"),
		grid: document.getElementById("sprite-grid"),
		page: document.getElementById("sprite-page"),
		prev: document.getElementById("sprite-prev"),
		next: document.getElementById("sprite-next"),
		close: document.getElementById("sprite-close"),
		remove: document.getElementById("sprite-remove"),
		sheetSearch: document.getElementById("sprite-sheet-search"),
		sheetSearchClear: document.getElementById("sprite-sheet-search-clear")
	}, () => playerFrame, () => auth.accountId,
	(sheet, index) => frameEditor.open(gameId, gameIndexReady, sheet ? { sheet, index } : null),
	// Saved custom frame sets (the "Frame sets" tab)
	{
		store: frameSetStore,
		apply: set => frameEditor.applySet(set, { enable: true }),
		edit: async set => {
			await frameEditor.open(gameId, gameIndexReady, null);
			await frameEditor.applySet(set);
		},
		disable: () => frameEditor.disable(),
		isActive: set => frameEditor.isActive(set)
	});

	// The "?" guide of the sprite window, for the tab that is open
	spritePicker.setGuide(new SpriteGuide({
		button: document.getElementById("sprite-guide-button"),
		panel: document.getElementById("sprite-guide"),
		dialog: document.querySelector("#sprite-modal .sprite-dialog")
	}, () => spritePicker.category));

	const frameEditor = new SpriteFrameEditor({
		modal: document.getElementById("frames-modal"),
		close: document.getElementById("frames-close"),
		sheetInput: document.getElementById("frames-sheet"),
		load: document.getElementById("frames-load"),
		zoomIn: document.getElementById("frames-zoom-in"),
		zoomOut: document.getElementById("frames-zoom-out"),
		zoomLabel: document.getElementById("frames-zoom-label"),
		viewport: document.getElementById("frames-viewport"),
		stage: document.getElementById("frames-stage"),
		sheetCanvas: document.getElementById("frames-sheet-canvas"),
		preview: document.getElementById("frames-preview"),
		list: document.getElementById("frames-list"),
		clear: document.getElementById("frames-clear"),
		enabled: document.getElementById("frames-enabled"),
		status: document.getElementById("frames-status"),
		save: document.getElementById("frames-save"),
		setName: document.getElementById("frames-set-name"),
		directional: document.getElementById("frames-directional"),
		dirGrid: document.getElementById("frames-dir-grid")
	}, () => playerFrame, frameSetStore);

	const spriteOverrides = new SpriteOverridesController({
		// A tab of the sprite picker (its panel is the "modal" it shows and hides)
		modal: document.getElementById("overrides-panel"),
		embedded: true,
		view: document.getElementById("overrides-view"),
		list: document.getElementById("overrides-list"),
		empty: document.getElementById("overrides-empty"),
		add: document.getElementById("overrides-add"),
		addPack: document.getElementById("overrides-add-pack"),
		packSelect: document.getElementById("overrides-pack"),
		status: document.getElementById("overrides-status"),
		editor: document.getElementById("overrides-editor"),
		editorTitle: document.getElementById("overrides-editor-title"),
		fromSheet: document.getElementById("overrides-from-sheet"),
		fromCurrent: document.getElementById("overrides-from-current"),
		fromPrev: document.getElementById("overrides-from-prev"),
		fromNext: document.getElementById("overrides-from-next"),
		fromAll: document.getElementById("overrides-from-all"),
		fromViewer: document.getElementById("overrides-from-viewer"),
		toSheet: document.getElementById("overrides-to-sheet"),
		toPrev: document.getElementById("overrides-to-prev"),
		toNext: document.getElementById("overrides-to-next"),
		toSame: document.getElementById("overrides-to-same"),
		toFrames: document.getElementById("overrides-to-frames"),
		toFrameSets: document.getElementById("overrides-to-framesets"),
		toViewer: document.getElementById("overrides-to-viewer"),
		zoom1: document.getElementById("overrides-zoom-1"),
		zoom2: document.getElementById("overrides-zoom-2"),
		seen: document.getElementById("overrides-seen"),
		seenList: document.getElementById("overrides-seen-list"),
		seenHint: document.getElementById("overrides-seen-hint"),
		seenClear: document.getElementById("overrides-seen-clear"),
		summary: document.getElementById("overrides-summary"),
		cancel: document.getElementById("overrides-cancel"),
		save: document.getElementById("overrides-save"),
		badge: document.getElementById("sprite-overrides-count")
	}, () => playerFrame);
	spriteOverrides.syncWith(spriteSync);
	// An override can show one of the saved frame sets
	spriteOverrides.setFrameSets(frameSetStore);
	spritePicker.setOverridesTab({
		open: () => spriteOverrides.open(),
		close: () => spriteOverrides.close()
	});

	const screenshotViewer = new ScreenshotViewerController({
		modal: document.getElementById("screenshot-viewer-modal"),
		viewport: document.getElementById("screenshot-viewer-viewport"),
		image: document.getElementById("screenshot-viewer-image"),
		zoomIn: document.getElementById("screenshot-viewer-zoom-in"),
		zoomOut: document.getElementById("screenshot-viewer-zoom-out"),
		zoomReset: document.getElementById("screenshot-viewer-zoom-reset"),
		close: document.getElementById("screenshot-viewer-close"),
	});
	chat.setScreenshotViewer((src, alt) => screenshotViewer.open(src, alt));

	const screenshots = new ScreenshotsController({
		modal: document.getElementById("screenshots-modal"),
		grid: document.getElementById("screenshots-grid"),
		page: document.getElementById("screenshots-page"),
		prev: document.getElementById("screenshots-prev"),
		next: document.getElementById("screenshots-next"),
		close: document.getElementById("screenshots-close"),
		confirmDialog: document.getElementById("screenshots-confirm"),
		confirmImage: document.getElementById("screenshots-confirm-image"),
		confirmOk: document.getElementById("screenshots-confirm-ok"),
		confirmCancel: document.getElementById("screenshots-confirm-cancel")
	}, () => playerFrame, (captureId, imageSrc) => {
		chat.attachScreenshot(captureId, imageSrc);
	}, (imageSrc, alt) => {
		screenshotViewer.open(imageSrc, alt);
	});

	const screenshotPreview = new ScreenshotPreviewController({
		modal: document.getElementById("screenshot-preview-modal"),
		image: document.getElementById("screenshot-preview-image"),
		error: document.getElementById("screenshot-preview-error"),
		save: document.getElementById("screenshot-preview-save"),
		send: document.getElementById("screenshot-preview-send"),
		close: document.getElementById("screenshot-preview-close"),
	}, (captureId, attachmentUrl) => {
		chat.attachScreenshot(captureId, attachmentUrl, { revokeOnClear: true });
	});

	window.openSaveFileManager = (id) => saveDialog.open(id ?? gameId);
	window.closeSaveFileManager = () => saveDialog.close();
	window.openSpritePicker = () => spritePicker.open(gameId, gameIndexReady);

	// The sheets of the game, for the sprites shown in the chat (emojis and shared items)
	let shareCatalog = null;
	// Sprites as chat emojis, :#{sheet}{index}: (see sprite-emojis.js)
	setSpriteEmojiSource({
		gameId: () => gameId,
		catalog: () => (shareCatalog ??= loadCharsetCatalog(gameIndexReady)),
		favorites: () => spritePicker.listFavorites(gameId),
		openPicker: sheet => {
			chat.closeEmojiPopups?.();
			void spritePicker.open(gameId, gameIndexReady, { search: sheet });
		}
	});
	window.openSavedScreenshots = (id) => screenshots.open(id ?? gameId);
	window.closeSavedScreenshots = () => screenshots.close();

	window.EasyRPGMultiplayer = createMultiplayerApi(chat, auth, {
		onSendMessage: (message, username, isGlobal) => {
			forwardChatMessage(playerFrame, message, username, isGlobal);
		},
		onSyncRulesUpdate: (update) => { void receiveServerSyncRulesUpdate(update); },
	});

	const setMapIdStatus = window.EasyRPGMultiplayer.setMapIdStatus.bind(window.EasyRPGMultiplayer);
	window.EasyRPGMultiplayer.setMapIdStatus = (id, mapName) => {
		currentMapId = id;
		if (!playerMapStarted) {
			playerMapStarted = true;
			setTimeout(() => {
				try {
					applyPendingInitialSyncRules(playerFrame?.contentWindow?.easyrpgPlayer);
				} catch (error) {
					console.error("Could not apply initial sync rules:", error);
					chat.receiveSystemMessage(`Could not load sync rules: ${error.message}`);
				}
			}, 0);
		}
		setMapIdStatus(id, mapName);
		if (currentPlayersMode === "map" && !playersList.hidden) {
			renderPlayers();
		}
		const teleportTarget = new URLSearchParams(window.location.search).get("tp");
		if (teleportTarget && /^\d+$/.test(teleportTarget)) {
			const params = new URLSearchParams(window.location.search);
			params.delete("tp");
			const query = params.toString();
			window.history.replaceState(
				null,
				"",
				`${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
			);
			handleChatCommand(`/tp ${teleportTarget}`, {
				showMessage: (line) => chat.receiveSystemMessage(line),
				getPlayer: () => playerFrame.contentWindow?.easyrpgPlayer,
				gameId,
			});
		}
	};
	window.EasyRPGMultiplayer.downloadScreenshot = () => downloadGameScreenshot(playerFrame, gameId);
	window.EasyRPGMultiplayer.openScreenshotPreview = async () => {
		const capture = await captureGameScreenshot(playerFrame, gameId);
		screenshotPreview.open(capture);
		if (capture.rawBuffer) {
			await uploadCapturedFrame(capture.rawBuffer, gameId).catch(() => {});
		}
	};

	const fullscreenApi = createFullscreenApi(gameMain);
	window.EasyRPGMultiplayer.fullscreen = fullscreenApi;

	const screenshotButton = document.getElementById("game-screenshot-button");
	setupScreenshotButton(screenshotButton, window.EasyRPGMultiplayer.openScreenshotPreview);

	const fullscreenButton = document.getElementById("game-fullscreen-button");
	setupFullscreenButton(fullscreenButton, () => window.EasyRPGMultiplayer?.fullscreen);

	// Keep the chat anchored to the newest messages when entering or leaving
	// fullscreen, in both regular and integrated chat modes (both fullscreen
	// the same game-main area).
	document.addEventListener("fullscreenchange", () => {
		chat.scrollToBottom();
	});

	const playerScaleDecrease = document.getElementById("player-scale-decrease");
	const playerScaleIncrease = document.getElementById("player-scale-increase");
	const playerScaleValue = document.getElementById("player-scale-value");
	let playerScale = getPlayerScale();

	if (playerScaleDecrease && playerScaleIncrease && playerScaleValue) {
		function updatePlayerScaleControl() {
			playerScaleValue.textContent = `${playerScale}x`;
			playerScaleValue.title = t("game.playerScale.ariaLabel", { scale: playerScale });
			playerScaleDecrease.disabled = playerScale <= PLAYER_SCALE_MIN;
			playerScaleIncrease.disabled = playerScale >= PLAYER_SCALE_MAX;
		}

		function changePlayerScale(step) {
			const nextScale = Math.min(PLAYER_SCALE_MAX, Math.max(PLAYER_SCALE_MIN, playerScale + step));
			if (nextScale === playerScale) {
				return;
			}
			playerScale = nextScale;
			savePlayerScale(nextScale);
			applyPlayerScale(nextScale);
			updatePlayerScaleControl();
		}

		updatePlayerScaleControl();
		playerScaleDecrease.addEventListener("click", () => changePlayerScale(-1));
		playerScaleIncrease.addEventListener("click", () => changePlayerScale(1));
		onLanguageChange(updatePlayerScaleControl);
	}

	setupVolumeControl(
		{
			master: document.getElementById("volume-master"),
			bgm: document.getElementById("volume-bgm"),
			sfx: document.getElementById("volume-sfx")
		},
		{
			master: document.getElementById("volume-master-value"),
			bgm: document.getElementById("volume-bgm-value"),
			sfx: document.getElementById("volume-sfx-value")
		},
		() => playerFrame.contentWindow?.easyrpgPlayer ?? null,
		window.EasyRPGMultiplayer
	);

	setupChatSystemStyle(document.getElementById("chat-system-style-toggle"), gameMain);
	setupChatGrouping(document.getElementById("chat-messages"));

	const chatPfpToggle = document.getElementById("chat-pfp-toggle");
	if (chatPfpToggle) {
		chatPfpToggle.checked = chat.showPfp;
		chatPfpToggle.addEventListener("change", () => {
			chat.setShowPfp(chatPfpToggle.checked);
		});
	}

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
		const mapLocations = getMapLocationsByGameId(gameId);
		whenPlayerReady(playerFrame, async () => {
			const locations = await mapLocations;
			const player = playerFrame.contentWindow?.easyrpgPlayer;
			if (typeof player?.setTeleportLocationName !== "function") {
				return;
			}
			for (const [mapId, location] of Object.entries(locations)) {
				const numericMapId = Number(mapId);
				if (
					Number.isSafeInteger(numericMapId) &&
					numericMapId > 0 &&
					typeof location?.name === "string" &&
					location.name.trim()
				) {
					player.setTeleportLocationName(numericMapId, location.name);
				}
			}
		});
		whenPlayerReady(playerFrame, sendNameToPlayer);
		whenPlayerReady(playerFrame, syncMutesToPlayer);
		whenPlayerReady(playerFrame, async () => {
			const player = playerFrame.contentWindow?.easyrpgPlayer;
			if (!player) return;
			try {
				if (initialSyncRulesApplied) return;
				let serverRules = pendingServerSyncRules ?? await serverSyncRulesPromise;
				if (pendingServerSyncRules &&
					(!serverRules || pendingServerSyncRules.updatedAt >= serverRules.updatedAt)) {
					serverRules = pendingServerSyncRules;
				}
				if (serverRules?.rules) {
					pendingServerSyncRules = serverRules;
					applyPendingInitialSyncRules(player);
					return;
				}
				if (latestServerSyncRulesUpdatedAt > 0 || requiredServerSyncRulesUpdatedAt > 0) {
					return;
				}
				pendingLocalSyncRules = loadSyncRules(gameId);
				applyPendingInitialSyncRules(player);
			} catch (error) {
				console.error("Could not load variable/switch sync rules:", error);
				chat.receiveSystemMessage(`Could not load sync rules: ${error.message}`);
			}
		});
		whenPlayerReady(playerFrame, () => forwardLanguage(playerFrame, getLanguage()));
		onLanguageChange((lang) => forwardLanguage(playerFrame, lang));
		window.addEventListener("storage", (event) => {
			if (event.key === "site-language" && event.newValue && event.newValue !== getLanguage()) {
				setLanguage(event.newValue);
			}
		});
		
		if (integratedChatEnabled) {
			initIntegratedChat(playerFrame, chat);
		}
		// Tab toggles between the game and the chat (with the in-game chat the player handles the game side)
		const chatFocus = setupChatFocusKeys({
			playerFrame,
			integrated: integratedChatEnabled,
			elements: {
				usernamePrompt: document.getElementById("username-prompt"),
				usernameInput: document.getElementById("username-input"),
			},
		});
		whenPlayerReady(playerFrame, chatFocus.onPlayerReady);
		void chat.loadInitialHistory(gameId).finally(() => {
			chat.showIntroductionMessagesIfEnabled();
		});
	}

	auth.init().then(() => {
		updateAccountMenu(auth);
		spriteSync.start(auth.accountId);
	});
	startPlaytimeTracker(auth, gameId);

	// The sprite windows know the game, and the saved sprite overrides reach the game as soon as it runs
	frameEditor.attach(gameId, gameIndexReady);
	spriteOverrides.attach(gameId, gameIndexReady);
	whenPlayerReady(playerFrame, () => spriteOverrides.applyToGame());
	spritePicker.restoreChosenSprite(gameId);

	// Sprite tools sent to the chat: the menus send them, a message shows them with an Add button
	// (see sprite-share.js)
	setShareTargets({
		gameId: () => gameId,
		// Not connected, or no chat name yet: the game sends no message
		canSend: () => {
			if (typeof playerFrame.contentWindow?.easyrpgPlayer?.sendChatMessage !== "function" ||
				!document.getElementById("connection-status")?.classList.contains("connected")) return "offline";
			return typeof auth.username === "string" && auth.username !== "" ? true : "noName";
		},
		send: message => forwardChatMessage(playerFrame, message, auth.username, chat.isGlobal),
		notify: message => chat.receiveSystemMessage(message),
		catalog: () => (shareCatalog ??= loadCharsetCatalog(gameIndexReady)),
		add: {
			sprite: item => spritePicker.addFavorite(gameId, item.sheet, item.index),
			"frame-set": item => {
				if (frameSetStore.find(item.sheet, item.frames, !!item.directional)) return "exists";
				return frameSetStore.add(item) ? "added" : "full";
			},
			override: item => spriteOverrides.addShared("override", item),
			pack: item => spriteOverrides.addShared("pack", item)
		},
		// Already the player's own: the message says so instead of offering Add
		has: {
			sprite: item => spritePicker.hasFavorite(gameId, item.sheet, item.index),
			"frame-set": item => !!frameSetStore.find(item.sheet, item.frames, !!item.directional),
			override: item => spriteOverrides.hasShared("override", item),
			pack: item => spriteOverrides.hasShared("pack", item)
		}
	});

	gameIndexReady.then((index) => {
		const systemName = index?.cache?.system && Object.keys(index.cache.system)[0];
		if (systemName) {
			setSystemImageStyles(gameId, systemName);
		}
	});
}