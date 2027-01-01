import { getMapLocationByGameIdAndMapId, mapLabel } from './map-names.js';
import { getGameName } from "./url.js";
import { createSmoothScroller } from "./smooth-scroll.js";
import { renderCaptureToPng } from "./capture-render.js";
import { saveCapture } from "./api-captures.js";
import { t } from "./i18n.js";
import { EmojiRegistry, appendMessageWithEmojis } from "./emojis.js";
import { EmojiPickerController } from "./emoji-picker.js";
import { CommandAutocompleteController } from "./command-autocomplete.js";
import { upgradeChatInputElement } from "./chat-input.js";
import { fetchUsernameById } from "./api-users.js";
import { handleChatCommand, showIntroductionMessagesIfEnabled as showEnabledIntroductionMessages } from "./commands/index.js";
import { SHARE_MESSAGE_REGEX, renderShareMessage, shareMessageText } from "./sprite-share.js";
import { parseCaptureMessage, formatOutgoingMessage } from "./capture-message.js";
import { parseReplyMessage, formatReplyMessage } from "./reply-message.js";
import { fetchGlobalChatHistory } from "./api-chat.js";
import { ChatHistoryStore } from "./chat-history.js";
import { loadItem, saveItem } from "./storage.js";
import { STORAGE_KEY_CHAT_PFP } from "./config.js";
import { resolvePfpUrl } from "./api-pfp.js";

// Pixels the message log scrolls per Up/Down key press in the chat input
const ARROW_SCROLL_STEP = 40;
const SCROLL_LOAD_THRESHOLD = 120;
const JUMP_BUTTON_THRESHOLD = 80;

export { parseCaptureMessage, formatOutgoingMessage };

/**
 * Normalize an author id coming from the game/server to a lookup key.
 *
 * Ids are 64-bit account ids, so they may arrive as a string or (lossily)
 * as a number. Zero/empty means "no author" (e.g. system messages).
 *
 * @param {*} authorId
 * @returns {string|null}
 */
function normalizeAuthorId(authorId) {
	if (authorId == null) {
		return null;
	}
	const id = String(authorId).trim();
	return id === "" || id === "0" ? null : id;
}

export function isCurrentUserMessageName(authorId, fallback, username, previousAccountIds) {
	return !!authorId
		&& !!fallback
		&& !!username
		&& fallback === username
		&& previousAccountIds.has(authorId);
}

/**
 * Chat UI controller.
 *
 * Manages the chat message list, the message input form, the local/global
 * scope toggle, and the global chat visibility toggle.
 *
 * A message starting with "!" is sent to the global chat whatever the scope
 * toggle says. The message log scrolls smoothly with the mouse wheel and with
 * Up/Down in the chat input.
 */
export class ChatController {
	#isGlobal = true;
	#showGlobal = true;
	#elements = {};
	#onSend = null;
	#mapRequestId = 0;
	#scroller = null;
	#emojiRegistry = null;
	#emojiPicker = null;
	#commandAutocomplete = null;
	#canModerate = false;
	#selfUsername = null;
	#currentMapId = null;
	#selfAccountId = null;
	#previousSelfAccountIds = new Set();
	#onBanAuthor = null;
	#isAuthorMuted = null;
	#onToggleMuteAuthor = null;
	#getUsernameById = null;
	#onViewScreenshot = null;
	#attachedCapture = null;
	#replyTarget = null;
	#replyIdPromise = null;
	#jumpGeneration = 0;
	#highlightTimer = null;
	#highlightElement = null;
	#history = new ChatHistoryStore();
	#historyGameId = null;
	#historyInitPromise = null;
	#isLoadingOlder = false;
	#isLoadingNewer = false;
	#showPfp = loadItem(STORAGE_KEY_CHAT_PFP) === "1";
	#pfpCache = new Map();
	#pfpPending = new Map();
	#messageChain = Promise.resolve();
	#formResizeObserver = null;

	/** Optional observers, used to mirror the chat into the in-game (integrated) chat */
	onMessageDisplayed = null;
	onMessagesCleared = null;
	/** Up/Down in the chat input scroll the message log (the in-game chat turns this off) */
	arrowKeysScrollLog = true;

	/**
	 * @param {Object} elements - DOM element references.
	 * @param {HTMLElement} elements.chatMessages
	 * @param {HTMLFormElement} elements.chatForm
	 * @param {HTMLInputElement} elements.chatInput
	 * @param {HTMLButtonElement} elements.chatScopeToggle
	 * @param {HTMLInputElement} elements.showGlobalToggle
	 * @param {HTMLElement} elements.connectionStatus
	 * @param {HTMLElement} elements.mapIdStatus
	 * @param {HTMLButtonElement} [elements.emojiToggle]
	 * @param {HTMLElement} [elements.emojiPicker]
	 * @param {HTMLElement} [elements.emojiSearch]
	 * @param {Function} onSend - Called with (message, isGlobal) when the user submits a message.
	 * @param {Object} [options]
	 * @param {boolean} [options.richInput=true]
	 * @param {boolean} [options.enableEmojis=true]
	 * @param {boolean} [options.defaultGlobal=true] - Whether messages default to global scope.
	 * @param {EmojiRegistry} [options.emojiRegistry]
	 * @param {Function} [options.getUsernameById] - Look up a user by account
	 *   id; defaults to the cached server lookup in api-users.js. Used to
	 *   resolve a chat message's authorId to a display name.
	 * @param {Function} [options.onViewScreenshot] - Called with (src, alt) when
	 *   a rendered chat screenshot is clicked.
	 */
	constructor(elements, onSend, options = {}) {
		this.#elements = { ...elements };
		this.#onSend = onSend;
		this.#isGlobal = Boolean(options.defaultGlobal ?? true);
		this.#getUsernameById = typeof options.getUsernameById === "function"
			? options.getUsernameById
			: fetchUsernameById;
		this.#onViewScreenshot = typeof options.onViewScreenshot === "function"
			? options.onViewScreenshot
			: null;
		this.#emojiRegistry = options.emojiRegistry ?? new EmojiRegistry();
		void this.#emojiRegistry.load();

		if (options.richInput !== false && this.#elements.chatInput && !this.#elements.chatInput.isContentEditable) {
			this.#elements.chatInput = upgradeChatInputElement(this.#elements.chatInput);
		}

		if (
			options.enableEmojis !== false &&
			(this.#elements.emojiToggle || this.#elements.emojiPicker || this.#elements.emojiSearch)
		) {
			this.#emojiPicker = new EmojiPickerController(
				{
					chatInput: this.#elements.chatInput,
					emojiToggle: this.#elements.emojiToggle,
					emojiPicker: this.#elements.emojiPicker,
					emojiSearch: this.#elements.emojiSearch,
				},
				this.#emojiRegistry
			);
			this.#emojiPicker.setDisabled(!!this.#elements.chatInput?.disabled);
		}
		this.#commandAutocomplete = new CommandAutocompleteController(
			this.#elements.chatInput,
			this.#elements.commandSuggestions,
			() => document.getElementById("Player")?.contentWindow?.easyrpgPlayer
		);
		this.#commandAutocomplete.setDisabled(!!this.#elements.chatInput?.disabled);

		this.#scroller = createSmoothScroller(this.#elements.chatMessages);

		this.#elements.chatForm.addEventListener("submit", (event) => this.#onSubmit(event));
		this.#elements.chatInput.addEventListener("keydown", (event) => this.#onInputKeyDown(event), { capture: true });
		this.#elements.chatInput.addEventListener("input", () => this.#reportTyping());
		if (this.#isDesktopLayout()) {
			this.#autogrowChatInput();
			this.#elements.chatInput.addEventListener("input", () => this.#autogrowChatInput());
			if (this.#elements.chatForm) {
				this.#formResizeObserver = new ResizeObserver(() => this.#syncChatFormHeight());
				this.#formResizeObserver.observe(this.#elements.chatForm);
				this.#syncChatFormHeight();
			}
		}
		this.#elements.chatScopeToggle?.addEventListener("click", () => this.toggleScope());
		this.#elements.showGlobalToggle?.addEventListener("change", () => {
			this.#showGlobal = this.#elements.showGlobalToggle.checked;
			this.#refreshVisibility();
		});
		this.#elements.chatAttachmentRemove?.addEventListener("click", () => {
			this.clearAttachedScreenshot();
			this.focusInput();
		});
		this.#elements.chatReplyCancel?.addEventListener("click", () => {
			this.clearReply();
			this.focusInput();
		});
		this.#elements.chatMessages?.addEventListener("scroll", () => this.#onMessagesScroll(), { passive: true });
		this.#elements.jumpToPresent?.addEventListener("click", () => {
			void this.jumpToPresent();
		});

		this.#updateScopeButton();
	}

	get attachedCaptureId() {
		return this.#attachedCapture?.captureId ?? null;
	}

	/**
	 * Attach a screenshot capture to the chat input without inserting its tag
	 * into the text box.
	 *
	 * @param {string} captureId - 14-character capture identifier
	 * @param {string} [previewUrl=""] - Optional image URL for thumbnail preview
	 * @param {{ revokeOnClear?: boolean }} [options]
	 */
	attachScreenshot(captureId, previewUrl = "", { revokeOnClear = false } = {}) {
		if (typeof captureId !== "string" || !/^[A-Za-z0-9]{14}$/.test(captureId)) {
			if (revokeOnClear && previewUrl) {
				URL.revokeObjectURL(previewUrl);
			}
			return;
		}
		this.clearAttachedScreenshot();
		this.#attachedCapture = { captureId, previewUrl, revokeOnClear: Boolean(revokeOnClear) };

		if (this.#elements.chatAttachment) {
			this.#elements.chatAttachment.hidden = false;
		}
		if (this.#elements.chatAttachmentImage) {
			if (previewUrl) {
				this.#elements.chatAttachmentImage.src = previewUrl;
				this.#elements.chatAttachmentImage.hidden = false;
			} else {
				this.#elements.chatAttachmentImage.removeAttribute("src");
				this.#elements.chatAttachmentImage.hidden = true;
			}
		}
		this.focusInput();
	}

	/**
	 * Remove any currently attached screenshot from the chat input.
	 */
	clearAttachedScreenshot() {
		if (this.#attachedCapture?.revokeOnClear && this.#attachedCapture.previewUrl) {
			URL.revokeObjectURL(this.#attachedCapture.previewUrl);
		}
		this.#attachedCapture = null;
		if (this.#elements.chatAttachment) {
			this.#elements.chatAttachment.hidden = true;
		}
		if (this.#elements.chatAttachmentImage) {
			this.#elements.chatAttachmentImage.removeAttribute("src");
			this.#elements.chatAttachmentImage.hidden = true;
		}
	}

	/**
	 * Set the global chat message being replied to and show the reply bar.
	 *
	 * @param {{ id?: string|number|null, createdAt?: number|null, author: string, authorId?: string|null, rawMessage?: string, snippet: string, data?: object, element?: HTMLElement }} target
	 */
	setReply(target) {
		if (!target) {
			this.clearReply();
			return;
		}
		if (!this.#isGlobal) {
			this.setScope(true);
		}
		const replyTarget = {
			id: target.id ?? null,
			createdAt: target.createdAt ?? null,
			author: target.author || t("chat.author.unknown"),
			authorId: target.authorId ?? null,
			rawMessage: target.rawMessage ?? "",
			snippet: target.snippet || "",
		};
		this.#replyTarget = replyTarget;
		if (this.#elements.chatReplyLabel) {
			this.#elements.chatReplyLabel.textContent = replyTarget.snippet
				? t("chat.reply.preview", { author: replyTarget.author, message: replyTarget.snippet })
				: t("chat.reply.previewAuthor", { author: replyTarget.author });
		}
		if (this.#elements.chatReply) {
			this.#elements.chatReply.hidden = false;
		}
		if (replyTarget.id == null && this.#historyGameId) {
			this.#replyIdPromise = this.#resolveReplyTargetId(replyTarget, target.data, target.element);
		} else {
			this.#replyIdPromise = null;
		}
		this.focusInput();
	}

	async #resolveReplyTargetId(replyTarget, entryData, element) {
		try {
			const { messages } = await fetchGlobalChatHistory(this.#historyGameId, { limit: 20 });
			let bestMatch = null;
			let bestDiff = Infinity;
			for (const msg of messages) {
				if (!msg || msg.id == null) continue;
				if (msg.message !== replyTarget.rawMessage) continue;
				if (replyTarget.authorId && msg.authorId && String(msg.authorId) !== String(replyTarget.authorId)) {
					continue;
				}
				if (!replyTarget.authorId && msg.author && replyTarget.author && msg.author !== replyTarget.author) {
					continue;
				}
				const diff = replyTarget.createdAt != null && msg.createdAt != null
					? Math.abs(msg.createdAt - replyTarget.createdAt)
					: 0;
				if (diff < bestDiff) {
					bestDiff = diff;
					bestMatch = msg;
				}
			}
			if (bestMatch) {
				replyTarget.id = bestMatch.id;
				if (entryData) {
					entryData.id = bestMatch.id;
				}
				if (element) {
					element.dataset.messageId = String(bestMatch.id);
				}
			}
		} catch {
			// Best-effort resolution; falls back to ts: if offline/unavailable.
		}
	}

	clearReply() {
		this.#replyTarget = null;
		this.#replyIdPromise = null;
		if (this.#elements.chatReply) {
			this.#elements.chatReply.hidden = true;
		}
		if (this.#elements.chatReplyLabel) {
			this.#elements.chatReplyLabel.textContent = "";
		}
	}

	setConnection(connected) {
		this.#elements.connectionStatus.classList.toggle("connected", connected);
		this.#elements.connectionStatus.setAttribute("aria-label", connected ? t("chat.status.connected") : t("chat.status.disconnected"));
		this.#elements.chatInput.disabled = !connected;

		if (this.#elements.chatScopeToggle) {
			this.#elements.chatScopeToggle.disabled = !connected;
		}
		this.#emojiPicker?.setDisabled(!connected);
		this.#commandAutocomplete?.setDisabled(!connected);
	}

	closeEmojiPopups() {
		this.#emojiPicker?.closeAll();
		this.#commandAutocomplete?.close();
	}

	/**
	 * @param {string|number|null} id current map id
	 * @param {string} [gameMapName] the map's name in the game, shown when
	 *   maps.json has no location for it
	 */
	async setMapId(id, gameMapName) {
		this.#currentMapId = id;
		const status = this.#elements.mapIdStatus;
		if (!status) {
			return;
		}

		const requestId = ++this.#mapRequestId;
		this.#showMapLabel(status, mapLabel(null, gameMapName, id), id);

		const location = await getMapLocationByGameIdAndMapId(getGameName(), id);

		// Ignore stale lookups if the player moved to another map meanwhile.
		if (requestId !== this.#mapRequestId) {
			return;
		}

		this.#showMapLabel(status, mapLabel(location, gameMapName, id), id);
		window.dispatchEvent(new CustomEvent("easyrpg:map-change", {
			detail: { gameId: getGameName(), mapId: id },
		}));
	}

	/** The location name, a link to its wiki page when maps.json has one */
	#showMapLabel(status, { name, wiki }, id) {
		const text = name ?? t("game.map.none");
		if (wiki) {
			const link = document.createElement("a");
			link.className = "connection-map-link";
			link.href = wiki;
			link.target = "_blank";
			link.rel = "noopener noreferrer";
			link.textContent = text;
			status.replaceChildren(link);
		} else {
			status.textContent = text;
		}
		status.title = id === null || id === undefined || id === "" ? text : `${text} · ${t("game.map.number", { id })}`;
	}

	toggleScope() {
		this.#isGlobal = !this.#isGlobal;
		if (!this.#isGlobal && this.#replyTarget) {
			this.clearReply();
		}
		this.#updateScopeButton();
	}

	setScope(isGlobal) {
		this.#isGlobal = !!isGlobal;
		if (!this.#isGlobal && this.#replyTarget) {
			this.clearReply();
		}
		this.#updateScopeButton();
	}

	setShowGlobal(show) {
		this.#showGlobal = !!show;
		if (this.#elements.showGlobalToggle) {
			this.#elements.showGlobalToggle.checked = this.#showGlobal;
		}
		this.#refreshVisibility();
	}

	get isGlobal() {
		return this.#isGlobal;
	}

	get showPfp() {
		return this.#showPfp;
	}

	/**
	 * Toggle whether profile pictures are shown next to chat messages.
	 * Persisted in localStorage; off by default.
	 *
	 * @param {boolean} show
	 */
	setShowPfp(show) {
		this.#showPfp = Boolean(show);
		saveItem(STORAGE_KEY_CHAT_PFP, this.#showPfp ? "1" : "0");
		this.#refreshPfp();
	}

	/**
	 * Resolve a profile picture URL for an account, caching the result so each
	 * user is looked up at most once per session.
	 *
	 * @param {string|null} accountId
	 * @returns {Promise<string|null>}
	 */
	async #getPfpUrl(accountId) {
		if (!accountId) {
			return null;
		}
		if (this.#pfpCache.has(accountId)) {
			return this.#pfpCache.get(accountId) ?? null;
		}
		if (this.#pfpPending.has(accountId)) {
			return this.#pfpPending.get(accountId);
		}
		const promise = (async () => {
			try {
				const user = await fetchUsernameById(accountId);
				const url = resolvePfpUrl(user?.pfpUrl ?? null);
				this.#pfpCache.set(accountId, url ?? null);
				return url ?? null;
			} catch {
				this.#pfpCache.set(accountId, null);
				return null;
			}
		})();
		this.#pfpPending.set(accountId, promise);
		try {
			return await promise;
		} finally {
			this.#pfpPending.delete(accountId);
		}
	}

	/**
	 * Add or remove profile picture images on every rendered message, depending
	 * on whether profile pictures are turned on or off.
	 */
	#refreshPfp() {
		if (!this.#elements.chatMessages) {
			return;
		}
		if (!this.#showPfp) {
			for (const img of this.#elements.chatMessages.querySelectorAll(".message-pfp")) {
				img.remove();
			}
			return;
		}
		// Add pfps to the first message of each run of consecutive messages from
		// the same author; pfps for repeats are intentionally skipped.
		let previousAuthorId = null;
		for (const msg of this.#elements.chatMessages.querySelectorAll(".chat-message")) {
			const authorId = msg.dataset.authorId || msg.dataset.accountId || null;
			if (!authorId || msg.querySelector(".message-pfp")) {
				previousAuthorId = authorId;
				continue;
			}
			if (authorId === previousAuthorId) {
				continue;
			}
			previousAuthorId = authorId;
			void this.#getPfpUrl(authorId).then((pfpUrl) => {
				if (!pfpUrl || msg.querySelector(".message-pfp")) {
					return;
				}
				const img = document.createElement("img");
				img.className = "message-pfp";
				img.src = pfpUrl;
				img.alt = "";
				img.width = 42;
				img.height = 42;
				img.loading = "lazy";
				img.onerror = () => {
					img.hidden = true;
				};
				msg.prepend(img);
			});
		}
	}

	setModeration({ enabled, selfUsername = null, selfAccountId = null, onBan = null } = {}) {
		this.#canModerate = !!enabled;
		this.#selfUsername = selfUsername ?? null;
		const nextSelfAccountId = normalizeAuthorId(selfAccountId);
		const previousSelfAccountId = normalizeAuthorId(this.#selfAccountId);
		if (previousSelfAccountId && previousSelfAccountId !== nextSelfAccountId) {
			this.#previousSelfAccountIds.add(previousSelfAccountId);
		}
		this.#selfAccountId = nextSelfAccountId;
		if (typeof onBan === "function") {
			this.#onBanAuthor = onBan;
		}
		this.#elements.chatMessages?.classList.toggle("chat-messages--moderator", this.#canModerate);
		if (!this.#canModerate || !this.#elements.chatMessages) {
			return;
		}
		for (const btn of this.#elements.chatMessages.querySelectorAll(".message-ban-btn")) {
			const msg = btn.closest(".chat-message");
			const author = msg?.dataset.author || "";
			const accountId = msg?.dataset.accountId || msg?.dataset.authorId || "";
			const isSelf = (this.#selfAccountId && accountId && String(this.#selfAccountId) === accountId)
				|| (this.#selfUsername && author && this.#selfUsername === author);
			btn.hidden = !!isSelf;
		}
		this.refreshMuteButtons();
	}

	setMuting({ isMuted = null, onToggleMute = null } = {}) {
		if (typeof isMuted === "function") {
			this.#isAuthorMuted = isMuted;
		}
		if (typeof onToggleMute === "function") {
			this.#onToggleMuteAuthor = onToggleMute;
		}
		this.refreshMuteButtons();
	}

	refreshMuteButtons() {
		if (!this.#elements.chatMessages) {
			return;
		}
		for (const btn of this.#elements.chatMessages.querySelectorAll(".message-mute-btn")) {
			const msg = btn.closest(".chat-message");
			const author = msg?.dataset.author || "";
			const accountId = normalizeAuthorId(msg?.dataset.accountId ?? msg?.dataset.authorId);
			const isSelf = (this.#selfAccountId && accountId && String(this.#selfAccountId) === accountId)
				|| (this.#selfUsername && author && this.#selfUsername === author);
			btn.hidden = !!isSelf || !accountId;
			if (!accountId) {
				continue;
			}
			const muted = !!this.#isAuthorMuted?.(accountId);
			const name = author || accountId;
			btn.textContent = muted ? t("mute.unmute") : t("mute.button");
			btn.title = muted ? t("mute.unmuteTitle", { name }) : t("mute.buttonTitle", { name });
			btn.classList.toggle("message-mute-btn--muted", muted);
			btn.setAttribute("aria-pressed", String(muted));
		}
	}

	/**
	 * Focus the chat text input so the user can start typing immediately.
	 *
	 * No-ops when the input is disabled (e.g. while disconnected).
	 */
	focusInput() {
		const input = this.#elements.chatInput;
		if (!input || input.disabled) {
			return;
		}
		input.focus();
	}

	/**
	 * Scroll the message log to the bottom (newest messages).
	 * Used when entering or leaving fullscreen so the chat stays anchored.
	 */
	scrollToBottom() {
		this.#scroller?.scrollToBottom();
	}

	/**
	 * Resolve an author id to a display name via the (cached) account
	 * lookup, falling back to `fallback` (the nametag carried by the
	 * message) when there is no id, the lookup fails, or the account has
	 * no username yet (e.g. an unnamed guest).
	 *
	 * @param {string|null} authorId - Normalized author/account id.
	 * @param {string|null} fallback - Name to use when unresolved.
	 * @returns {Promise<string|null>}
	 */
	async #resolveAuthorName(authorId, fallback) {
		if (!authorId) {
			return fallback;
		}
		if (isCurrentUserMessageName(
			authorId,
			fallback,
			this.#selfUsername,
			this.#previousSelfAccountIds
		)) {
			return fallback;
		}
		try {
			const user = await this.#getUsernameById(authorId);
			if (typeof user?.username === "string" && user.username !== "") {
				return user.username;
			}
		} catch {
			// Unknown id / server error: keep the fallback name.
		}
		return fallback;
	}

	/**
	 * Load the initial page of persistent global chat history for a game.
	 *
	 * @param {string} gameId
	 * @returns {Promise<void>}
	 */
	loadInitialHistory(gameId) {
		this.#historyGameId = gameId;
		this.#historyInitPromise = (async () => {
			try {
				const { messages, hasMore } = await fetchGlobalChatHistory(gameId, { limit: 50 });
				const added = this.#history.prependHistory(messages, hasMore);
				if (added.length === 0) {
					return;
				}
				const windowEntries = this.#history.resetWindowToPresent();
				const built = await this.#buildBatch(windowEntries);
				const fragment = document.createDocumentFragment();
				for (const item of built) {
					if (item?.element) {
						fragment.appendChild(item.element);
					}
					if (item?.displayInfo) {
						this.onMessageDisplayed?.(item.displayInfo);
					}
				}
				this.#elements.chatMessages.replaceChildren(fragment);
				this.#refreshVisibility();
				this.#scroller.scrollToBottom();
				this.#updateJumpButton();
			} catch (error) {
				console.warn("Could not load global chat history:", error);
			}
		})();
		return this.#historyInitPromise;
	}

	async jumpToPresent() {
		const entries = this.#history.resetWindowToPresent();
		const built = await this.#buildBatch(entries);
		const fragment = document.createDocumentFragment();
		for (const item of built) {
			if (item?.element) {
				fragment.appendChild(item.element);
			}
		}
		this.#elements.chatMessages.replaceChildren(fragment);
		this.#refreshVisibility();
		this.#scroller.scrollToBottom();
		this.#updateJumpButton();
	}

	#updateJumpButton() {
		const btn = this.#elements.jumpToPresent;
		const container = this.#elements.chatMessages;
		if (!btn || !container) {
			return;
		}
		const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
		const shouldShow = !this.#history.isAtPresentWindow || distanceFromBottom > JUMP_BUTTON_THRESHOLD;
		btn.hidden = !shouldShow;
	}

	#onMessagesScroll() {
		const container = this.#elements.chatMessages;
		if (!container) {
			return;
		}
		this.#updateJumpButton();

		const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
		if (container.scrollTop <= SCROLL_LOAD_THRESHOLD) {
			void this.#loadOlderMessages();
		} else if (distanceFromBottom <= SCROLL_LOAD_THRESHOLD && this.#history.hasNewerCached) {
			void this.#loadNewerMessages();
		}
	}

	async #loadOlderMessages() {
		if (this.#isLoadingOlder) {
			return;
		}
		const container = this.#elements.chatMessages;
		if (!container) {
			return;
		}

		this.#isLoadingOlder = true;
		try {
			let batch = this.#history.takeOlderBatch();
			if (!batch && this.#history.hasMoreFromServer && this.#historyGameId) {
				const { messages, hasMore } = await fetchGlobalChatHistory(this.#historyGameId, {
					before: this.#history.oldestServerId,
					limit: 50,
				});
				this.#history.prependHistory(messages, hasMore);
				batch = this.#history.takeOlderBatch();
			}
			if (!batch || batch.items.length === 0) {
				return;
			}

			const built = await this.#buildBatch(batch.items);
			const fragment = document.createDocumentFragment();
			for (const item of built) {
				if (item?.element) {
					fragment.appendChild(item.element);
				}
			}

			const prevScrollHeight = container.scrollHeight;
			const prevScrollTop = container.scrollTop;
			container.prepend(fragment);
			this.#refreshVisibility();
			// Adjust scrollTop immediately after prepend so the viewport stays anchored.
			container.scrollTop = prevScrollTop + (container.scrollHeight - prevScrollHeight);

			for (let i = 0; i < batch.trimBottomCount; i++) {
				container.lastElementChild?.remove();
			}
			this.#updateJumpButton();
		} catch (error) {
			console.warn("Could not load older chat messages:", error);
		} finally {
			this.#isLoadingOlder = false;
		}
	}

	async #loadNewerMessages() {
		if (this.#isLoadingNewer) {
			return;
		}
		const container = this.#elements.chatMessages;
		if (!container) {
			return;
		}

		this.#isLoadingNewer = true;
		try {
			const batch = this.#history.takeNewerBatch();
			if (!batch || batch.items.length === 0) {
				return;
			}

			const built = await this.#buildBatch(batch.items);
			const fragment = document.createDocumentFragment();
			for (const item of built) {
				if (item?.element) {
					fragment.appendChild(item.element);
				}
			}

			container.append(fragment);
			this.#refreshVisibility();

			if (batch.trimTopCount > 0) {
				const prevScrollHeight = container.scrollHeight;
				for (let i = 0; i < batch.trimTopCount; i++) {
					container.firstElementChild?.remove();
				}
				const removedHeight = prevScrollHeight - container.scrollHeight;
				container.scrollTop = Math.max(0, container.scrollTop - removedHeight);
			}
			this.#updateJumpButton();
		} finally {
			this.#isLoadingNewer = false;
		}
	}

	async #buildEntryElement(entry, previousAuthorId = null) {
		if (!entry) {
			return null;
		}
		if (entry.kind === "system") {
			return {
				element: this.#buildSystemElement(entry),
				displayInfo: { author: "[info]", message: entry.message, isGlobal: false },
			};
		}
		return this.#buildChatElement(entry.data, previousAuthorId);
	}

	/**
	 * Build a batch of entries in order, threading the previous author id so
	 * profile pictures only appear on the first message of a run of consecutive
	 * messages from the same author.
	 *
	 * @param {object[]} entries
	 * @returns {Promise<Array>}
	 */
	async #buildBatch(entries) {
		const previousIds = [];
		let previous = null;
		for (const entry of entries) {
			previousIds.push(previous);
			previous = entry?.kind === "system"
				? null
				: normalizeAuthorId(entry.data?.authorId ?? entry.data?.accountId);
		}
		return Promise.all(entries.map((entry, i) => this.#buildEntryElement(entry, previousIds[i])));
	}

	async receiveMessage(data) {
		if (!data || typeof data.message !== "string") {
			return;
		}
		// Serialize processing so consecutive messages are always rendered in
		// order; the previous author is known from the last rendered message.
		this.#messageChain = this.#messageChain.then(() => this.#renderIncomingMessage(data));
	}

	async #renderIncomingMessage(data) {
		if (this.#historyInitPromise) {
			await this.#historyInitPromise;
		}

		const normalizedData = {
			...data,
			createdAt: data.createdAt ?? Date.now(),
		};
		const lastMessage = this.#elements.chatMessages?.lastElementChild;
		const previousAuthorId = lastMessage?.dataset?.authorId || lastMessage?.dataset?.accountId || null;
		const built = await this.#buildChatElement(normalizedData, previousAuthorId);
		if (!built) {
			return;
		}

		const wasAtPresent = this.#history.isAtPresentWindow;
		const follow = wasAtPresent && this.#scroller.isAtBottom();
		this.#history.appendEntry({ kind: "chat", data: normalizedData });
		this.onMessageDisplayed?.(built.displayInfo);

		if (wasAtPresent) {
			const { trimTopCount } = this.#history.advanceLiveWindow();
			this.#elements.chatMessages.appendChild(built.element);
			for (let i = 0; i < trimTopCount; i++) {
				this.#elements.chatMessages.firstElementChild?.remove();
			}
			this.#refreshVisibility();
			if (follow) {
				this.#scroller.scrollToBottom();
			}
		}
		this.#updateJumpButton();
	}

	async #buildChatElement(data, previousAuthorId = null) {
		if (!data || typeof data.message !== "string") {
			return null;
		}

		const isGlobal = !!data.isGlobal;
		const isPersonal = !!data.isPersonal;
		// authorId is the author's account id; accountId is the legacy name
		// for the same id. Resolve it to a display name (server/cache),
		// falling back to the nametag the sender carried (data.author).
		const authorId = normalizeAuthorId(data.authorId ?? data.accountId);
		const fallbackAuthor = typeof data.author === "string" && data.author !== "" ? data.author : null;
		const [location, authorName] = await Promise.all([
			isGlobal
				? getMapLocationByGameIdAndMapId(getGameName(), data.mapId)
				: null,
			this.#resolveAuthorName(authorId, fallbackAuthor),
		]);

		const messageElement = document.createElement("div");
		messageElement.className = `chat-message ${isPersonal
			? "chat-message--personal"
			: isGlobal ? "chat-message--global" : "chat-message--local"}`;
		messageElement.dataset.global = String(isGlobal);
		messageElement.dataset.personal = String(isPersonal);
		if (authorId) {
			messageElement.dataset.authorId = authorId;
		}
		if (authorName) {
			messageElement.dataset.author = authorName;
		}
		if (data.accountId != null) {
			messageElement.dataset.accountId = String(data.accountId);
		}
		if (data.createdAt != null) {
			messageElement.dataset.createdAt = String(data.createdAt);
		}
		if (data.id != null) {
			messageElement.dataset.messageId = String(data.id);
		}

		const metaElement = document.createElement("div");
		metaElement.className = "message-meta";

		const scopeElement = document.createElement("span");
		scopeElement.className = "message-scope";
		scopeElement.textContent = isPersonal
			? t("chat.scope.personal")
			: isGlobal ? t("chat.scope.global") : t("chat.scope.local");
		scopeElement.title = isPersonal
			? t("chat.scope.title.personal")
			: isGlobal ? t("chat.scope.title.global") : t("chat.scope.title.local");

		const authorElement = document.createElement("a");
		authorElement.className = "message-author";
		authorElement.textContent = authorName || t("chat.author.unknown");
		if (authorId) {
			authorElement.href = `/account/${encodeURIComponent(authorId)}`;
			authorElement.target = "_blank";
			authorElement.rel = "noopener noreferrer";
		}

		metaElement.append(scopeElement, authorElement);

		if (location?.name) {
			const mapElement = document.createElement("a");
			mapElement.className = "message-map";
			mapElement.textContent = location.name;

			if (location.wiki) {
				mapElement.href = location.wiki;
				mapElement.target = "_blank";
				mapElement.rel = "noopener noreferrer";
				mapElement.title = t("chat.map.wiki.title", { name: location.name });
			}

			metaElement.append(mapElement);
		}

		const received = new Date(data.createdAt ?? Date.now());
		const timeElement = document.createElement("time");
		timeElement.className = "message-time";
		timeElement.dateTime = received.toISOString();
		timeElement.textContent = received.toLocaleTimeString([], {
			hour: "2-digit",
			minute: "2-digit"
		});
		timeElement.title = received.toLocaleString();

		metaElement.append(timeElement);

		const replyParsed = data.replyTo
			? {
				ref: `id:${data.replyTo.id}`,
				replyToId: Number(data.replyTo.id),
				author: data.replyTo.author || t("chat.author.unknown"),
				snippet: data.replyTo.snippet || "",
				body: data.message,
			}
			: parseReplyMessage(data.message);
		const messageBody = replyParsed ? replyParsed.body : data.message;
		const messageSnippet = this.#extractMessageSnippet(messageBody);
		messageElement.dataset.rawSnippet = messageSnippet;

		if (isGlobal) {
			const replyButton = document.createElement("button");
			replyButton.type = "button";
			replyButton.className = "message-reply-btn";
			replyButton.textContent = t("chat.reply.button");
			replyButton.title = t("chat.reply.buttonTitle", { name: authorName || t("chat.author.unknown") });
			replyButton.addEventListener("click", () => {
				this.setReply({
					id: data.id ?? null,
					createdAt: data.createdAt ?? null,
					author: authorName || t("chat.author.unknown"),
					authorId,
					rawMessage: messageBody,
					snippet: messageSnippet,
					data,
					element: messageElement,
				});
			});
			metaElement.append(replyButton);
		}

		if (authorName || authorId || data.accountId != null) {
			const isSelf = (this.#selfAccountId && authorId && String(this.#selfAccountId) === authorId)
				|| (this.#selfAccountId && data.accountId != null && String(this.#selfAccountId) === String(data.accountId))
				|| (this.#selfUsername && authorName && this.#selfUsername === authorName);
			const muteAccountId = normalizeAuthorId(data.accountId ?? authorId);
			if (muteAccountId) {
				const muteButton = document.createElement("button");
				muteButton.type = "button";
				const isMuted = !!this.#isAuthorMuted?.(muteAccountId);
				muteButton.className = `message-mute-btn${isMuted ? " message-mute-btn--muted" : ""}`;
				const displayName = authorName || muteAccountId;
				muteButton.textContent = isMuted ? t("mute.unmute") : t("mute.button");
				muteButton.title = isMuted
					? t("mute.unmuteTitle", { name: displayName })
					: t("mute.buttonTitle", { name: displayName });
				muteButton.setAttribute("aria-pressed", String(isMuted));
				muteButton.hidden = !!isSelf;
				muteButton.addEventListener("click", () => {
					this.#onToggleMuteAuthor?.({
						username: authorName || null,
						accountId: muteAccountId
					});
				});
				metaElement.append(muteButton);
			}
			const banButton = document.createElement("button");
			banButton.type = "button";
			banButton.className = "message-ban-btn";
			banButton.textContent = t("ban.button");
			banButton.title = t("ban.buttonTitle", { name: authorName || authorId || String(data.accountId) });
			banButton.hidden = !!isSelf;
			banButton.addEventListener("click", () => {
				this.#onBanAuthor?.({
					username: authorName || null,
					accountId: data.accountId ?? authorId
				});
			});
			metaElement.append(banButton);
		}

		const textElement = document.createElement("span");
		textElement.className = "message-text";

		// Check if message is a capture reference (with optional caption text)
		const captureParsed = parseCaptureMessage(messageBody);
		// A sprite tool sent to the chat (see sprite-share.js): a card with an Add button
		const shareMatch = captureParsed ? null : messageBody.match(SHARE_MESSAGE_REGEX);
		if (shareMatch) {
			renderShareMessage(textElement, shareMatch[1], shareMatch[2], () => {
				appendMessageWithEmojis(textElement, messageBody, this.#emojiRegistry);
			});
		} else if (captureParsed) {
			const { captureId, text: captionText } = captureParsed;
			const gameId = getGameName();
			if (gameId) {
				if (captionText) {
					if (this.#emojiRegistry && !this.#emojiRegistry.isLoaded) {
						await this.#emojiRegistry.ready;
					}
					const captionElement = document.createElement("span");
					captionElement.className = "message-capture-caption";
					appendMessageWithEmojis(captionElement, captionText, this.#emojiRegistry);

					const captureSlot = document.createElement("div");
					captureSlot.className = "message-capture-slot";
					textElement.append(captionElement, captureSlot);
					await this.#renderCapture(captureId, gameId, captureSlot);
				} else {
					await this.#renderCapture(captureId, gameId, textElement);
				}
			} else {
				textElement.textContent = messageBody;
			}
		} else {
			if (this.#emojiRegistry && !this.#emojiRegistry.isLoaded) {
				await this.#emojiRegistry.ready;
			}
			appendMessageWithEmojis(textElement, messageBody, this.#emojiRegistry);
		}

		// Only show a pfp on the first message of a run of consecutive messages
		// from the same author; a message from a different author resets the run.
		if (this.#showPfp && authorId && authorId !== previousAuthorId) {
			const pfpUrl = await this.#getPfpUrl(authorId);
			if (pfpUrl) {
				const img = document.createElement("img");
				img.className = "message-pfp";
				img.src = pfpUrl;
				img.alt = "";
				img.width = 42;
				img.height = 42;
				img.loading = "lazy";
				img.onerror = () => {
					img.hidden = true;
				};
				messageElement.prepend(img);
			}
		}

		const body = document.createElement("div");
		body.className = "message-body";
		body.append(metaElement);
		if (replyParsed) {
			const replyQuote = document.createElement("button");
			replyQuote.type = "button";
			replyQuote.className = "message-reply-quote";
			replyQuote.title = t("chat.reply.jumpTitle");
			const replyText = replyParsed.snippet
				? t("chat.reply.quote", { author: replyParsed.author, message: replyParsed.snippet })
				: t("chat.reply.quoteAuthor", { author: replyParsed.author });
			replyQuote.textContent = replyText;
			replyQuote.addEventListener("click", () => {
				void this.#scrollToReplyTarget(replyParsed);
			});
			body.append(replyQuote);
		}
		body.append(textElement);
		messageElement.append(body);
		const baseDisplayMessage = shareMatch ? shareMessageText(messageBody) : messageBody;
		const displayMessage = replyParsed
			? `${replyParsed.snippet
				? t("chat.reply.quote", { author: replyParsed.author, message: replyParsed.snippet })
				: t("chat.reply.quoteAuthor", { author: replyParsed.author })} ${baseDisplayMessage}`
			: baseDisplayMessage;
		return {
			element: messageElement,
			displayInfo: {
				author: authorElement.textContent,
				message: displayMessage,
				isGlobal,
				isPersonal
			},
		};
	}

	/**
	 * Render a frame capture from binary data.
	 *
	 * The capture is shown as a spoiler: a wide button that only fetches and
	 * renders the screenshot once it is clicked. This keeps the chat responsive
	 * and avoids downloading/rendering captures the user does not want to see.
	 *
	 * @param {string} captureId - 14-character capture ID
	 * @param {string} gameId - Game ID
	 * @param {HTMLElement} container - Element to append the spoiler to
	 */
	async #renderCapture(captureId, gameId, container) {
		container.replaceChildren();

		const button = document.createElement("button");
		button.type = "button";
		button.className = "message-spoiler";
		button.textContent = t("chat.capture.show");
		button.setAttribute("aria-expanded", "false");

		const content = document.createElement("div");
		content.className = "message-spoiler-content";
		content.hidden = true;

		container.append(button, content);

		button.addEventListener("click", async () => {
			button.disabled = true;
			button.textContent = t("chat.capture.loading");
			try {
				const pngBase64 = await this.#loadCapturePng(captureId, gameId);
				if (pngBase64) {
					const img = document.createElement("img");
					img.src = "data:image/png;base64," + pngBase64;
					img.alt = t("chat.capture.alt");
					img.style.maxWidth = "100%";
					img.style.height = "auto";
					img.style.border = "1px solid #444";
					img.style.borderRadius = "4px";
					img.style.margin = "4px 0";
					img.style.display = "block";

					const wrapper = document.createElement("div");
					wrapper.className = "message-capture";

					const trigger = document.createElement("button");
					trigger.type = "button";
					trigger.className = "message-capture-trigger";
					trigger.setAttribute("aria-label", t("screenshots.open"));
					trigger.appendChild(img);
					trigger.addEventListener("click", () => {
						this.#onViewScreenshot?.(img.src, img.alt);
					});
					wrapper.appendChild(trigger);

					const actions = document.createElement("div");
					actions.className = "message-capture-actions";

					const saveButton = document.createElement("button");
					saveButton.type = "button";
					saveButton.className = "message-capture-action";
					saveButton.appendChild(this.#createBookmarkIcon());
					saveButton.setAttribute("aria-label", t("chat.capture.save"));
					saveButton.title = t("chat.capture.save");
					saveButton.addEventListener("click", async (event) => {
						event.preventDefault();
						event.stopPropagation();
						saveButton.disabled = true;
						try {
							await saveCapture(captureId, gameId);
							saveButton.classList.add("is-saved");
						} catch (error) {
							console.error("Failed to save capture:", error);
							saveButton.textContent = "!";
						} finally {
							saveButton.disabled = false;
						}
					});

					const downloadButton = document.createElement("button");
					downloadButton.type = "button";
					downloadButton.className = "message-capture-action";
					downloadButton.appendChild(this.#createDownloadIcon());
					downloadButton.setAttribute("aria-label", t("chat.capture.download"));
					downloadButton.title = t("chat.capture.download");
					downloadButton.addEventListener("click", (event) => {
						event.preventDefault();
						event.stopPropagation();
						const link = document.createElement("a");
						link.href = img.src;
						link.download = `capture-${captureId}.png`;
						document.body.append(link);
						link.click();
						link.remove();
					});

					actions.append(saveButton, downloadButton);
					wrapper.appendChild(actions);

					content.replaceChildren(wrapper);
					content.hidden = false;
					button.remove();
					return;
				}
				// Rendering failed - reveal the capture reference as a fallback.
				content.textContent = `[${captureId}]`;
				content.hidden = false;
			} catch (error) {
				console.error("Failed to render capture:", error);
				content.textContent = `[${captureId}]`;
				content.hidden = false;
			} finally {
				button.disabled = false;
				button.textContent = t("chat.capture.show");
			}
		});
	}

	/**
	 * Set the callback used to open a chat screenshot in the screenshot viewer.
	 *
	 * @param {Function|null} handler
	 */
	setScreenshotViewer(handler) {
		this.#onViewScreenshot = typeof handler === "function" ? handler : null;
	}

	#createBookmarkIcon() {
		return this.#createActionIcon("M6 3.5h12a1 1 0 0 1 1 1v16l-7-4.5-7 4.5v-16a1 1 0 0 1 1-1Z");
	}

	#createDownloadIcon() {
		return this.#createActionIcon("M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14");
	}

	#createActionIcon(pathData) {
		const svgNs = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(svgNs, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("aria-hidden", "true");
		svg.classList.add("message-capture-action-icon");
		const path = document.createElementNS(svgNs, "path");
		path.setAttribute("d", pathData);
		svg.appendChild(path);
		return svg;
	}

	/**
	 * Fetch a capture's binary data and render it to a base64 PNG string.
	 * Returns null when the player API is unavailable or rendering fails.
	 *
	 * @param {string} captureId - 14-character capture ID
	 * @param {string} gameId - Game ID
	 * @returns {Promise<string|null>}
	 */
	async #loadCapturePng(captureId, gameId) {
		const playerFrame = document.getElementById("Player");
		const player = playerFrame?.contentWindow?.easyrpgPlayer;
		return renderCaptureToPng(player, captureId, gameId);
	}

	#extractMessageSnippet(messageBody) {
		const captureParsed = parseCaptureMessage(messageBody);
		if (captureParsed) {
			return captureParsed.text || t("chat.capture.alt");
		}
		if (SHARE_MESSAGE_REGEX.test(messageBody)) {
			return shareMessageText(messageBody);
		}
		return messageBody;
	}

	#matchesReplyEntry(entry, reply) {
		if (!entry || entry.kind !== "chat" || !entry.data) {
			return false;
		}
		const data = entry.data;
		if (reply.ref.startsWith("id:")) {
			const targetId = reply.ref.slice(3);
			if (data.id != null) {
				return String(data.id) === targetId;
			}
			const rawBody = parseReplyMessage(data.message)?.body ?? data.message;
			const snippet = this.#extractMessageSnippet(rawBody);
			const cleanSnippet = (reply.snippet || "").replace(/\u2026$/, "");
			if (cleanSnippet && snippet.startsWith(cleanSnippet)) {
				if (!reply.author || !data.author || data.author === reply.author) {
					return true;
				}
			}
			return false;
		}
		if (reply.ref.startsWith("ts:")) {
			const targetTs = reply.ref.slice(3);
			if (data.createdAt != null && String(data.createdAt) === targetTs) {
				return true;
			}
			const tsNum = Number(targetTs);
			if (Number.isFinite(tsNum) && data.createdAt != null && Math.abs(data.createdAt - tsNum) < 10000) {
				const rawBody = parseReplyMessage(data.message)?.body ?? data.message;
				const snippet = this.#extractMessageSnippet(rawBody);
				if (reply.snippet && snippet.startsWith(reply.snippet.replace(/\u2026$/, ""))) {
					return true;
				}
			}
		}
		return false;
	}

	#findReplyElement(reply) {
		const container = this.#elements.chatMessages;
		if (!container) return null;
		const messages = container.querySelectorAll(".chat-message");
		const cleanSnippet = (reply.snippet || "").replace(/\u2026$/, "");
		if (reply.ref.startsWith("id:")) {
			const targetId = reply.ref.slice(3);
			for (const el of messages) {
				if (el.dataset.messageId === targetId) return el;
			}
			if (cleanSnippet) {
				for (let i = messages.length - 1; i >= 0; i--) {
					const el = messages[i];
					if (el.dataset.messageId) continue;
					const snippet = el.dataset.rawSnippet ?? "";
					if (snippet.startsWith(cleanSnippet) && (!reply.author || !el.dataset.author || el.dataset.author === reply.author)) {
						return el;
					}
				}
			}
		} else if (reply.ref.startsWith("ts:")) {
			const targetTs = reply.ref.slice(3);
			for (const el of messages) {
				if (el.dataset.createdAt === targetTs) return el;
			}
			const tsNum = Number(targetTs);
			if (Number.isFinite(tsNum)) {
				for (const el of messages) {
					const elTs = Number(el.dataset.createdAt);
					if (Number.isFinite(elTs) && Math.abs(elTs - tsNum) < 10000) {
						const snippet = el.dataset.rawSnippet ?? (el.querySelector(".message-text")?.textContent ?? "");
						if (cleanSnippet && snippet.startsWith(cleanSnippet)) {
							return el;
						}
					}
				}
			}
		}
		return null;
	}

	async #scrollToReplyTarget(reply) {
		if (!reply?.ref || !this.#elements.chatMessages) return;
		const generation = ++this.#jumpGeneration;

		let targetEl = this.#findReplyElement(reply);
		if (!targetEl) {
			let index = this.#history.findEntryIndex((entry) => this.#matchesReplyEntry(entry, reply));
			let pagesFetched = 0;
			while (index < 0 && this.#history.hasMoreFromServer && this.#historyGameId && pagesFetched < 5) {
				pagesFetched++;
				try {
					const { messages, hasMore } = await fetchGlobalChatHistory(this.#historyGameId, {
						before: this.#history.oldestServerId,
						limit: 100,
					});
					if (generation !== this.#jumpGeneration) return;
					this.#history.prependHistory(messages, hasMore);
					index = this.#history.findEntryIndex((entry) => this.#matchesReplyEntry(entry, reply));
				} catch {
					break;
				}
			}

			let itemsToRender = null;
			if (index >= 0) {
				const focused = this.#history.focusEntryAt(index);
				if (focused && !focused.alreadyRendered && focused.items) {
					itemsToRender = focused.items;
				}
			} else if (reply.replyToId != null && this.#historyGameId) {
				try {
					const { messages, hasMore } = await fetchGlobalChatHistory(this.#historyGameId, {
						aroundId: reply.replyToId,
						limit: 50,
					});
					if (generation !== this.#jumpGeneration) return;
					if (messages.length > 0) {
						itemsToRender = this.#history.enterDetachedWindow(messages, hasMore);
					}
				} catch {
					// Ignore network error; target remains unreachable.
				}
			}

			if (itemsToRender) {
				const built = await this.#buildBatch(itemsToRender);
				if (generation !== this.#jumpGeneration) return;
				const fragment = document.createDocumentFragment();
				for (const item of built) {
					if (item?.element) {
						fragment.appendChild(item.element);
					}
				}
				this.#elements.chatMessages.replaceChildren(fragment);
				this.#refreshVisibility();
				this.#updateJumpButton();
			}
			targetEl = this.#findReplyElement(reply);
		}

		if (!targetEl || generation !== this.#jumpGeneration) return;

		if (targetEl.hasAttribute("hidden") && !this.#showGlobal) {
			this.setShowGlobal(true);
			if (this.#elements.showGlobalToggle) {
				this.#elements.showGlobalToggle.checked = true;
			}
		}
		targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
		if (this.#highlightTimer) {
			window.clearTimeout(this.#highlightTimer);
			this.#highlightElement?.classList.remove("chat-message--highlight");
		}
		targetEl.classList.remove("chat-message--highlight");
		void targetEl.offsetWidth;
		targetEl.classList.add("chat-message--highlight");
		this.#highlightElement = targetEl;
		this.#highlightTimer = window.setTimeout(() => {
			targetEl.classList.remove("chat-message--highlight");
			if (this.#highlightElement === targetEl) {
				this.#highlightElement = null;
				this.#highlightTimer = null;
			}
		}, 1600);
	}

	clearMessages() {
		this.#history.clear();
		this.clearReply();
		this.#elements.chatMessages.replaceChildren();
		this.#updateJumpButton();
		this.onMessagesCleared?.();
	}

	#buildSystemElement(entry) {
		const messageElement = document.createElement("div");
		messageElement.className = "chat-message chat-message--system";
		messageElement.dataset.system = "true";

		const metaElement = document.createElement("div");
		metaElement.className = "message-meta";

		const received = new Date(entry.createdAt ?? Date.now());
		const timeElement = document.createElement("time");
		timeElement.className = "message-time";
		timeElement.dateTime = received.toISOString();
		timeElement.textContent = received.toLocaleTimeString([], {
			hour: "2-digit",
			minute: "2-digit"
		});
		timeElement.title = received.toLocaleString();
		metaElement.textContent = entry.message;
		metaElement.append(timeElement);

		messageElement.append(metaElement);
		return messageElement;
	}

	/**
	 * Display an informational system message in the chat log.
	 *
	 * System messages come from the server/game, not from a player: they have
	 * no scope, author or map, are always visible regardless of the
	 * global/local toggle, and are styled as system messages.
	 *
	 * @param {string} message - The system message text.
	 */
	receiveSystemMessage(message) {
		if (typeof message !== "string" || message.trim() === "") {
			return;
		}

		const entry = {
			kind: "system",
			message,
			createdAt: Date.now(),
		};
		const messageElement = this.#buildSystemElement(entry);

		const wasAtPresent = this.#history.isAtPresentWindow;
		const follow = wasAtPresent && this.#scroller.isAtBottom();
		this.#history.appendEntry(entry);
		this.onMessageDisplayed?.({ author: "[info]", message, isGlobal: false });

		if (wasAtPresent) {
			const { trimTopCount } = this.#history.advanceLiveWindow();
			this.#elements.chatMessages.appendChild(messageElement);
			for (let i = 0; i < trimTopCount; i++) {
				this.#elements.chatMessages.firstElementChild?.remove();
			}
			this.#refreshVisibility();
			if (follow) {
				this.#scroller.scrollToBottom();
			}
		}
		this.#updateJumpButton();
	}

	showIntroductionMessagesIfEnabled() {
		showEnabledIntroductionMessages((line) => this.receiveSystemMessage(line));
	}

	#onSubmit(event) {
		event.preventDefault();

		this.#emojiPicker?.closeAll();
		this.#commandAutocomplete?.close();

		let message = this.#elements.chatInput.value.trim();
		let isGlobal = this.#isGlobal;
		if (message.startsWith("/")) {
			handleChatCommand(message, {
				showMessage: (line) => this.receiveSystemMessage(line),
				clearMessages: () => this.clearMessages(),
				getPlayer: () => document.getElementById("Player")?.contentWindow?.easyrpgPlayer,
				sendMessage: this.#onSend,
				gameId: window.gameId,
				mapId: this.#currentMapId,
			});
		} else {
			// "!" at the start sends this one message to the global chat
			if (message.startsWith("!")) {
				isGlobal = true;
				message = message.slice(1).trim();
			}
			const captureId = this.#attachedCapture?.captureId ?? null;
			if (!message && !captureId) return;

			if (message) {
				this.#emojiRegistry?.recordEmojisInMessage(message);
			}

			let outgoingMessage = formatOutgoingMessage(message, captureId);
			const replyTarget = this.#replyTarget;
			const replyIdPromise = this.#replyIdPromise;
			if (captureId) {
				this.clearAttachedScreenshot();
			}
			if (replyTarget) {
				this.clearReply();
			}
			if (replyTarget) {
				void (async () => {
					if (replyTarget.id == null && replyIdPromise) {
						await replyIdPromise;
					}
					const formatted = formatReplyMessage(replyTarget, outgoingMessage);
					if (typeof this.#onSend === "function") {
						this.#onSend(formatted, true);
					}
				})();
			} else if (typeof this.#onSend === "function") {
				this.#onSend(outgoingMessage, isGlobal);
			}
		}

		this.#elements.chatInput.value = "";
		this.#autogrowChatInput();
		this.#reportTyping();
		this.#elements.chatInput.focus();
		// Show the conversation again, the own message arrives at the bottom
		this.#scroller.scrollToBottom();
	}

	/**
	 * Tells the game when the player is typing a message, which shows the typing
	 * bubble above their character (and to the others). Commands don't count.
	 * Does nothing with a player that doesn't have the typing bubble.
	 */
	#reportTyping() {
		const player = document.getElementById("Player")?.contentWindow?.easyrpgPlayer;
		const text = this.#elements.chatInput.value.trim();
		if (text && !text.startsWith("/")) {
			player?.notifyOwnTyping?.();
		} else {
			player?.stopOwnTyping?.();
		}
	}

	#isDesktopLayout() {
		return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
	}

	#autogrowChatInput() {
		const input = this.#elements.chatInput;
		if (!input) return;
		if (!this.#isDesktopLayout()) {
			input.style.height = "";
			return;
		}
		input.style.height = "auto";
		input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
	}

	#syncChatFormHeight() {
		const form = this.#elements.chatForm;
		const container = form?.closest(".chat-container");
		if (!form || !container) return;
		if (form.offsetHeight === 0) return;
		container.style.setProperty("--chat-form-height", `${form.offsetHeight}px`);
	}

	#onInputKeyDown(event) {
		if (this.#commandAutocomplete?.handleInputKeyDown(event)) {
			return;
		}
		if (this.#emojiPicker?.handleInputKeyDown(event)) {
			return;
		}
		if (event.key === "Escape" && this.#replyTarget) {
			event.preventDefault();
			this.clearReply();
			return;
		}
		if (!this.arrowKeysScrollLog || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
			return;
		}
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			this.#scroller.scrollBy(event.key === "ArrowUp" ? -ARROW_SCROLL_STEP : ARROW_SCROLL_STEP);
		}
	}

	#updateScopeButton() {
		const toggle = this.#elements.chatScopeToggle;
		if (!toggle) return;

		if (this.#isGlobal) {
			toggle.textContent = t("chat.scope.global");
			toggle.title = t("chat.scope.title.global");
			toggle.setAttribute("aria-pressed", "true");
			toggle.classList.add("chat-scope-toggle--global");
			toggle.classList.remove("chat-scope-toggle--local");
		} else {
			toggle.textContent = t("chat.scope.local");
			toggle.title = t("chat.scope.title.local");
			toggle.setAttribute("aria-pressed", "false");
			toggle.classList.add("chat-scope-toggle--local");
			toggle.classList.remove("chat-scope-toggle--global");
		}
	}

	#refreshVisibility() {
		const messages = this.#elements.chatMessages.querySelectorAll(".chat-message");
		for (const message of messages) {
			const isGlobal = message.dataset.global === "true";
			if (isGlobal && !this.#showGlobal) {
				message.setAttribute("hidden", "");
			} else {
				message.removeAttribute("hidden");
			}
		}
	}
}
