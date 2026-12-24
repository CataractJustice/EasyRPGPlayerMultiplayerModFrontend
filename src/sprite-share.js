/**
 * Sending sprite tools to the chat: a favorite sprite, a frame set, a sprite override or a
 * pack of overrides. Whoever sees the message can add the item to their own.
 *
 * The item does not fit in a chat message (a pack can hold 100 overrides), so a copy is kept
 * on the server (POST /api/sprite-shares) and the message carries its id at the end:
 * "Sprite: Hero #3 [Ab12Cd34Ef56Gh]". In the chat log the message becomes a card with a
 * picture of the item and an Add button. The game's chat bubbles already leave out a
 * [14 letters] tag (it is the one screenshots use), so above a character only the words show.
 */

import { getApiBaseUrl } from "./config.js";
import { t } from "./i18n.js";
import { loadCharsetImage, drawSpriteThumb, drawFrameThumb, findSheet } from "./charset-catalog.js";
import { previewFrame } from "./frame-sets.js";

/** A message that is some words, then a share id: "Sprite: Hero #3 [Ab12Cd34Ef56Gh]". */
export const SHARE_MESSAGE_REGEX = /^(\S[\s\S]*?)\s+\[([A-Za-z0-9]{14})\]$/;

export const SHARE_KINDS = ["sprite", "frame-set", "override", "pack"];

const THUMB_BOX = { width: 24, height: 32 };
// The words of a message are cut to this, so the id always fits (a message is at most 512 bytes)
const MAX_LABEL = 120;

/**
 * What the page gives this module (see game-bootstrap.js):
 *  - gameId(): the game
 *  - canSend(): true, or why a message can not be sent now: "offline" or "noName"
 *  - send(message): sends a chat message in the scope the chat is in
 *  - catalog(): Promise of the sheets of the game (charset-catalog.js)
 *  - add: {sprite(item), "frame-set"(item), override(item), pack(item)} add a shared item to
 *    the player's own; each resolves with "added", "exists" or "full"
 *  - has: the same kinds; whether the player already has the item (true/false or a Promise)
 */
let targets = null;

export function setShareTargets(value) {
	targets = value;
}

function apiUrl(path) {
	const base = getApiBaseUrl();
	return !base || base === "/" ? path : `${base.replace(/\/$/, "")}${path}`;
}

async function createShare(gameId, kind, item) {
	const response = await fetch(apiUrl("/api/sprite-shares"), {
		method: "POST",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		credentials: "include",
		body: JSON.stringify({ gameId, kind, item })
	});
	if (!response.ok) {
		const error = new Error(`Server returned ${response.status}`);
		error.status = response.status;
		throw error;
	}
	const data = await response.json();
	if (typeof data?.id !== "string" || !/^[A-Za-z0-9]{14}$/.test(data.id)) {
		throw new Error("No share id");
	}
	return data.id;
}

// One request per id, also when the same message is shown twice
const shares = new Map();

function fetchShare(id) {
	let promise = shares.get(id);
	if (!promise) {
		promise = fetch(apiUrl(`/api/sprite-shares/${encodeURIComponent(id)}`), {
			headers: { Accept: "application/json" },
			credentials: "include"
		})
			.then(response => (response.ok ? response.json() : null))
			.then(share => (share && SHARE_KINDS.includes(share.kind) && share.item && typeof share.item === "object" ? share : null))
			.catch(() => null);
		shares.set(id, promise);
		// A failed lookup may work later (the server was restarting)
		promise.then(share => {
			if (!share) shares.delete(id);
		});
	}
	return promise;
}

function spriteName(sheet, index) {
	return index >= 0 ? `${sheet} #${index}` : t("share.label.allOf", { sheet });
}

/** The words that describe an item, in the language of the page. */
export function shareLabel(kind, item) {
	switch (kind) {
		case "sprite":
			return t("share.label.sprite", { name: spriteName(item.sheet, item.index) });
		case "frame-set":
			return t("share.label.frameSet", { name: item.name || item.sheet, count: item.frames?.length ?? 0 });
		case "override": {
			const to = item.toFrames
				? t("share.label.toFrames", { name: item.toName || item.toSheet })
				: item.toIndex >= 0 ? `${item.toSheet} #${item.toIndex}` : item.toSheet;
			return t("share.label.override", { from: spriteName(item.fromSheet, item.fromIndex), to });
		}
		case "pack":
			return t("share.label.pack", { name: item.name, count: item.rules?.length ?? 0 });
		default:
			return "";
	}
}

function clip(text) {
	const clean = String(text).replace(/[\u0000-\u001f\u007f[\]]/g, " ").replace(/\s+/g, " ").trim();
	return clean.length > MAX_LABEL ? `${clean.slice(0, MAX_LABEL - 1)}…` : clean;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** A paper plane: the "send to chat" icon. */
export function createSendIcon() {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("aria-hidden", "true");
	svg.setAttribute("class", "share-send-icon");
	const path = document.createElementNS(SVG_NS, "path");
	path.setAttribute("d", "M3 11.5 21 3l-8.5 18-2.2-7.3L3 11.5Zm7.3 2.2L21 3");
	path.setAttribute("fill", "none");
	path.setAttribute("stroke", "currentColor");
	path.setAttribute("stroke-width", "2");
	path.setAttribute("stroke-linejoin", "round");
	path.setAttribute("stroke-linecap", "round");
	svg.appendChild(path);
	return svg;
}

/**
 * A button that sends an item to the chat. `getItem` gives the item when it is pressed.
 * `className` is the look of the menu it is in.
 */
export function createShareButton(kind, getItem, className = "") {
	const button = document.createElement("button");
	button.type = "button";
	button.className = `share-send-button ${className}`.trim();
	button.title = t("share.send");
	button.setAttribute("aria-label", t("share.send"));
	button.appendChild(createSendIcon());
	button.addEventListener("click", event => {
		event.stopPropagation();
		event.preventDefault();
		void sendToChat(kind, getItem(), button);
	});
	return button;
}

function flash(button, state) {
	if (!button) return;
	button.classList.remove("is-sent", "is-failed");
	button.classList.add(state);
	clearTimeout(button._shareTimer);
	button._shareTimer = setTimeout(() => button.classList.remove(state), 1600);
}

/** Sends an item to the chat. Resolves with true when the message went out. */
export async function sendToChat(kind, item, button = null) {
	if (!targets || !SHARE_KINDS.includes(kind) || !item) return false;
	if (button?.disabled) return false;
	if (button) button.disabled = true;
	try {
		const can = targets.canSend?.() ?? true;
		if (can !== true) {
			targets.notify?.(t(can === "noName" ? "share.error.noName" : "share.error.offline"));
			flash(button, "is-failed");
			return false;
		}
		const id = await createShare(targets.gameId(), kind, item);
		const sent = targets.send(`${clip(shareLabel(kind, item))} [${id}]`);
		if (sent === false) throw new Error("Not sent");
		flash(button, "is-sent");
		if (button) button.title = t("share.sent");
		return true;
	} catch (error) {
		console.warn("Could not send to the chat", error);
		targets.notify?.(error?.status === 429 ? t("share.error.tooMany") : t("share.error.send"));
		flash(button, "is-failed");
		return false;
	} finally {
		if (button) {
			button.disabled = false;
			setTimeout(() => {
				button.title = t("share.send");
			}, 1600);
		}
	}
}

// ---------- the chat card ----------

async function drawThumb(canvas, sheet, index, catalog) {
	const found = findSheet(catalog, sheet);
	if (!found) return;
	try {
		const image = await loadCharsetImage(targets.gameId(), found.filename);
		drawSpriteThumb(canvas, image, index >= 0 ? index : 0, THUMB_BOX);
	} catch {
		// No picture: the words are enough
	}
}

async function drawFrame(canvas, sheet, frame, catalog) {
	const found = findSheet(catalog, sheet);
	if (!found || !frame) return;
	try {
		drawFrameThumb(canvas, await loadCharsetImage(targets.gameId(), found.filename), frame, THUMB_BOX);
	} catch {
		// No picture
	}
}

function thumbCanvas() {
	const canvas = document.createElement("canvas");
	canvas.className = "message-share-thumb";
	canvas.width = THUMB_BOX.width;
	canvas.height = THUMB_BOX.height;
	return canvas;
}

async function fillPreview(preview, kind, item) {
	const catalog = await (targets?.catalog?.() ?? {});
	const add = () => preview.appendChild(thumbCanvas());
	if (kind === "sprite") {
		await drawThumb(add(), item.sheet, item.index, catalog);
	} else if (kind === "frame-set") {
		await drawFrame(add(), item.sheet, previewFrame(item.frames, item.directional), catalog);
	} else if (kind === "override") {
		const from = add();
		const arrow = document.createElement("span");
		arrow.className = "message-share-arrow";
		arrow.textContent = "→";
		preview.appendChild(arrow);
		const to = add();
		const toIndex = item.toIndex >= 0 ? item.toIndex : Math.max(0, item.fromIndex);
		await Promise.all([
			drawThumb(from, item.fromSheet, item.fromIndex, catalog),
			// To a frame set: its first frame
			item.toFrames ? drawFrame(to, item.toSheet, previewFrame(item.toFrames, item.toDirectional), catalog) : drawThumb(to, item.toSheet, toIndex, catalog)
		]);
	} else if (kind === "pack") {
		// The replacements of its first overrides
		await Promise.all(item.rules.slice(0, 3).map(rule => (rule.toFrames
			? drawFrame(add(), rule.toSheet, previewFrame(rule.toFrames, rule.toDirectional), catalog)
			: drawThumb(add(), rule.toSheet, rule.toIndex >= 0 ? rule.toIndex : Math.max(0, rule.fromIndex), catalog))));
	}
}

const ADD_RESULTS = {
	added: "share.add.added",
	exists: "share.add.exists",
	full: "share.add.full"
};

/**
 * Shows a shared item in a chat message: its picture, what it is and an Add button. Until
 * the item is known the message's own words show; when the id is not a shared item, the
 * message is shown as it is, by `showAsText`.
 *
 * @param {HTMLElement} container - The message text element
 * @param {string} label - The words of the message
 * @param {string} id - The share id
 * @param {Function} showAsText - Shows the whole message as plain text in `container`
 */
export function renderShareMessage(container, label, id, showAsText) {
	const card = document.createElement("span");
	card.className = "message-share";

	const preview = document.createElement("span");
	preview.className = "message-share-preview";
	preview.setAttribute("aria-hidden", "true");

	const text = document.createElement("span");
	text.className = "message-share-text";
	text.textContent = label;

	const addButton = document.createElement("button");
	addButton.type = "button";
	addButton.className = "message-share-add";
	addButton.textContent = t("share.add.button");
	addButton.title = t("share.add.title");
	addButton.disabled = true;

	card.append(preview, text, addButton);
	container.replaceChildren(card);

	fetchShare(id).then(share => {
		if (!share) {
			container.replaceChildren();
			showAsText();
			return;
		}
		const { kind, item } = share;
		card.dataset.kind = kind;
		text.textContent = shareLabel(kind, item);
		text.title = text.textContent;
		if (share.gameId !== targets?.gameId?.()) {
			addButton.textContent = t("share.add.otherGame");
			return;
		}
		void fillPreview(preview, kind, item);
		// Already theirs: said straight away, nothing to add
		Promise.resolve(targets?.has?.[kind]?.(item)).catch(() => false).then(has => {
			if (addButton.classList.contains("is-added")) return;
			if (has) {
				addButton.textContent = t("share.add.exists");
				addButton.classList.add("is-added");
				addButton.disabled = true;
			} else {
				addButton.disabled = false;
			}
		});
		addButton.addEventListener("click", async () => {
			const add = targets?.add?.[kind];
			if (!add) return;
			addButton.disabled = true;
			let result = null;
			try {
				result = await add(item);
			} catch (error) {
				console.warn("Could not add the shared item", error);
			}
			addButton.textContent = t(ADD_RESULTS[result] ?? "share.add.failed");
			addButton.classList.toggle("is-added", result === "added" || result === "exists");
			// Failed or full: it can be tried again
			addButton.disabled = result === "added" || result === "exists";
		});
	});
}

/** The words of a share message, without the id: what the in-game chat shows. */
export function shareMessageText(message) {
	const match = typeof message === "string" ? message.match(SHARE_MESSAGE_REGEX) : null;
	return match ? match[1] : message;
}
