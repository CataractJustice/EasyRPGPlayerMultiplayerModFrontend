const savedRanges = new WeakMap();

const CARET_ANCHOR = "\u200B";
const NEWLINE_PLACEHOLDER = "\u2060";
const EMOJI_QUERY_REGEX = /(?:^|[\s\u00a0\u200B]):([^\s:\u00a0\u200B]+)$/;

function isEmojiImg(node) {
	return node?.nodeType === Node.ELEMENT_NODE && node.tagName === "IMG";
}

function isCaretAnchorNode(node) {
	return node?.nodeType === Node.TEXT_NODE && node.textContent === CARET_ANCHOR;
}

/**
 * Serialize a DOM node inside the rich chat input into plain text,
 * converting emoji <img> nodes into `:${emojiName}:`.
 *
 * @param {Node} node
 * @returns {string}
 */
export function serializeChatInputNode(node, { display = false } = {}) {
	if (!node) {
		return "";
	}

	if (node.nodeType === Node.TEXT_NODE) {
		return (node.textContent ?? "").replace(/\u00a0/g, " ").replace(/\u200B/g, "").replace(/\u2060/g, "");
	}

	if (node.nodeType === Node.ELEMENT_NODE) {
		const el = /** @type {HTMLElement} */ (node);
		if (el.classList?.contains("chat-user-mention")) {
			return display
				? (el.dataset.displayText ?? el.dataset.username ?? el.dataset.userId ?? "")
				: (el.dataset.userId ?? "");
		}
		if (el.classList?.contains("chat-path-target")) {
			return display
				? (el.dataset.displayText ?? el.dataset.eventId ?? "")
				: (el.dataset.eventId ?? "");
		}
		if (el.tagName === "IMG" && el.dataset?.emoji) {
			return `:${el.dataset.emoji}:`;
		}
		if (el.tagName === "BR") {
			return "";
		}
	}

	let result = "";
	for (const child of node.childNodes) {
		result += serializeChatInputNode(child, { display });
	}
	return result;
}

function getSerializedOffset(editor, container, offset, { display = false } = {}) {
	const range = editor.ownerDocument.createRange();
	range.selectNodeContents(editor);
	range.setEnd(container, offset);
	return serializeChatInputNode(range.cloneContents(), { display }).length;
}

/**
 * Get the current selection as offsets in the plain-text chat value.
 *
 * @param {HTMLInputElement|HTMLElement} input
 * @returns {{start: number, end: number}|null}
 */
export function getChatInputSelection(input, options = {}) {
	if (typeof input?.selectionStart === "number" && typeof input?.selectionEnd === "number") {
		return { start: input.selectionStart, end: input.selectionEnd };
	}
	if (!input?.isContentEditable) {
		return null;
	}

	const current = getSelectionInside(input);
	const range = current?.range ?? savedRanges.get(input);
	if (!range || !input.contains(range.commonAncestorContainer)) {
		return null;
	}
	return {
		start: getSerializedOffset(input, range.startContainer, range.startOffset, options),
		end: getSerializedOffset(input, range.endContainer, range.endOffset, options),
	};
}

function findDomPointAtOffset(root, targetOffset) {
	let currentOffset = 0;
	let result = null;

	function visit(node) {
		if (result) {
			return;
		}
		if (node.nodeType === Node.TEXT_NODE) {
const text = node.textContent ?? "";
const serialized = text.replace(/\u00a0/g, " ").replace(/\u200B/g, "").replace(/\u2060/g, "");
if (targetOffset <= currentOffset + serialized.length) {
	let originalOffset = 0;
	let visibleOffset = 0;
	while (originalOffset < text.length && visibleOffset < targetOffset - currentOffset) {
		if (text[originalOffset] !== "\u200B" && text[originalOffset] !== "\u2060") {
			visibleOffset++;
		}
		originalOffset++;
	}
				result = { node, offset: originalOffset };
				return;
			}
			currentOffset += serialized.length;
			return;
		}
		if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "IMG" && node.dataset?.emoji) {
			const length = `:${node.dataset.emoji}:`.length;
			if (targetOffset < currentOffset + length) {
				result = { node: root, offset: Array.prototype.indexOf.call(root.childNodes, node) };
				return;
			}
			currentOffset += length;
			return;
		}
		if (node.nodeType === Node.ELEMENT_NODE && node.classList?.contains("chat-user-mention")) {
			const length = (node.dataset.userId ?? "").length;
			if (targetOffset < currentOffset + length) {
				result = { node: root, offset: Array.prototype.indexOf.call(root.childNodes, node) };
				return;
			}
			currentOffset += length;
			return;
		}
		if (node.nodeType === Node.ELEMENT_NODE && node.classList?.contains("chat-path-target")) {
			const length = (node.dataset.eventId ?? "").length;
			if (targetOffset < currentOffset + length) {
				result = { node: root, offset: Array.prototype.indexOf.call(root.childNodes, node) };
				return;
			}
			currentOffset += length;
			return;
		}
		for (const child of node.childNodes ?? []) {
			visit(child);
			if (result) {
				return;
			}
		}
	}

	visit(root);
	return result ?? { node: root, offset: root.childNodes.length };
}

/**
 * Replace a range in the chat's plain-text value while preserving rich emoji nodes.
 *
 * @param {HTMLInputElement|HTMLElement} input
 * @param {number} start
 * @param {number} end
 * @param {string} replacement
 */
export function replaceChatInputTextRange(input, start, end, replacement) {
	if (typeof input?.setRangeText === "function") {
		input.setRangeText(replacement, start, end, "end");
		input.dispatchEvent(new Event("input", { bubbles: true }));
		const caret = start + replacement.length;
		input.setSelectionRange(caret, caret);
		return;
	}
	if (!input?.isContentEditable) {
		return;
	}

	const range = input.ownerDocument.createRange();
	const startPoint = findDomPointAtOffset(input, start);
	const endPoint = findDomPointAtOffset(input, end);
	range.setStart(startPoint.node, startPoint.offset);
	range.setEnd(endPoint.node, endPoint.offset);
	range.deleteContents();
	const insertedText = replacement.endsWith(" ")
		? `${replacement.slice(0, -1)}\u00a0`
		: replacement;
	const inserted = input.ownerDocument.createTextNode(insertedText);
	range.insertNode(inserted);
	setCollapsedSelection(input, inserted, insertedText.length);
	input.dispatchEvent(new Event("input", { bubbles: true }));
	setCollapsedSelection(input, inserted, insertedText.length);
}

/**
 * Insert a visually rich user mention while serializing it as the user's ID.
 *
 * @param {HTMLInputElement|HTMLElement} input
 * @param {number} start
 * @param {number} end
 * @param {{id: string, name: string|null, accountType: string}} user
 * @param {string} accountTypeLabel
 * @param {boolean} [appendSpace]
 */
export function replaceChatInputWithUserMention(input, start, end, user, accountTypeLabel, appendSpace = true) {
	if (!input?.isContentEditable) {
		replaceChatInputTextRange(input, start, end, `${user.id}${appendSpace ? " " : ""}`);
		return;
	}

	const editor = input;
	const range = editor.ownerDocument.createRange();
	const startPoint = findDomPointAtOffset(editor, start);
	const endPoint = findDomPointAtOffset(editor, end);
	range.setStart(startPoint.node, startPoint.offset);
	range.setEnd(endPoint.node, endPoint.offset);
	range.deleteContents();

	const name = user.name || String(user.id);
	const mention = editor.ownerDocument.createElement("span");
	mention.className = "chat-user-mention";
	mention.contentEditable = "false";
	mention.dataset.userId = String(user.id);
	mention.dataset.username = name;
	mention.dataset.accountType = user.accountType;
	mention.dataset.displayText = `${name} (${accountTypeLabel})`;
	mention.setAttribute("aria-label", mention.dataset.displayText);
	mention.title = `${mention.dataset.displayText} · ${user.id}`;

	const nameElement = editor.ownerDocument.createElement("span");
	nameElement.className = "chat-user-mention-name";
	nameElement.textContent = name;
	const typeElement = editor.ownerDocument.createElement("span");
	typeElement.className = "chat-user-mention-type";
	typeElement.textContent = accountTypeLabel;
	mention.append(nameElement, typeElement);

	const space = appendSpace ? editor.ownerDocument.createTextNode("\u00a0") : null;
	const fragment = editor.ownerDocument.createDocumentFragment();
	fragment.append(mention);
	if (space) {
		fragment.append(space);
	}
	range.insertNode(fragment);
	if (space) {
		setCollapsedSelection(editor, space, space.length);
	} else {
		const mentionIndex = Array.prototype.indexOf.call(editor.childNodes, mention);
		setCollapsedSelection(editor, editor, mentionIndex + 1);
	}
	editor.dispatchEvent(new Event("input", { bubbles: true }));
	if (space) {
		setCollapsedSelection(editor, space, space.length);
	} else {
		const mentionIndex = Array.prototype.indexOf.call(editor.childNodes, mention);
		setCollapsedSelection(editor, editor, mentionIndex + 1);
	}
}

/**
 * Insert a rich teleport target while serializing it as the event ID.
 *
 * @param {HTMLElement|HTMLInputElement} input
 * @param {number} start
 * @param {number} end
 * @param {{id: string, mapName: string, x: number, y: number}} target
 * @param {boolean} [appendSpace]
 */
export function replaceChatInputWithTeleportTarget(input, start, end, target, appendSpace = true) {
	if (!input?.isContentEditable) {
		replaceChatInputTextRange(input, start, end, `${target.id}${appendSpace ? " " : ""}`);
		return;
	}

	const editor = input;
	const range = editor.ownerDocument.createRange();
	const startPoint = findDomPointAtOffset(editor, start);
	const endPoint = findDomPointAtOffset(editor, end);
	range.setStart(startPoint.node, startPoint.offset);
	range.setEnd(endPoint.node, endPoint.offset);
	range.deleteContents();

	const displayText = `${target.mapName} (Event ${target.id} · X: ${target.x} · Y: ${target.y})`;
	const token = editor.ownerDocument.createElement("span");
	token.className = "chat-path-target";
	token.contentEditable = "false";
	token.dataset.eventId = String(target.id);
	token.dataset.displayText = displayText;
	token.setAttribute("aria-label", displayText);
	token.title = displayText;

	const mapName = editor.ownerDocument.createElement("span");
	mapName.className = "chat-path-target-name";
	mapName.textContent = target.mapName;
	const eventInfo = editor.ownerDocument.createElement("span");
	eventInfo.className = "chat-path-target-info";
	eventInfo.textContent = `Event ${target.id} · X: ${target.x} · Y: ${target.y}`;
	token.append(mapName, eventInfo);

	const space = appendSpace ? editor.ownerDocument.createTextNode("\u00a0") : null;
	const fragment = editor.ownerDocument.createDocumentFragment();
	fragment.append(token);
	if (space) {
		fragment.append(space);
	}
	range.insertNode(fragment);
	if (space) {
		setCollapsedSelection(editor, space, space.length);
	} else {
		const tokenIndex = Array.prototype.indexOf.call(editor.childNodes, token);
		setCollapsedSelection(editor, editor, tokenIndex + 1);
	}
	editor.dispatchEvent(new Event("input", { bubbles: true }));
	if (space) {
		setCollapsedSelection(editor, space, space.length);
	} else {
		const tokenIndex = Array.prototype.indexOf.call(editor.childNodes, token);
		setCollapsedSelection(editor, editor, tokenIndex + 1);
	}
}

/**
 * Get text and caret offsets as they should be rendered in integrated chat.
 */
export function getChatInputDisplayState(input) {
	if (input?.dataset?.richChatInput !== "true") {
		const text = String(input?.value ?? "");
		const start = input?.selectionStart ?? text.length;
		const end = input?.selectionEnd ?? text.length;
		const backward = input?.selectionDirection === "backward";
		return {
			text,
			anchor: backward ? end : start,
			caret: backward ? start : end,
		};
	}

	const text = serializeChatInputNode(input, { display: true });
	const current = getSelectionInside(input);
	const selection = current?.selection;
	if (selection && input.contains(selection.anchorNode) && input.contains(selection.focusNode)) {
		return {
			text,
			anchor: getSerializedOffset(input, selection.anchorNode, selection.anchorOffset, { display: true }),
			caret: getSerializedOffset(input, selection.focusNode, selection.focusOffset, { display: true }),
		};
	}

	const range = savedRanges.get(input);
	const caret = range && input.contains(range.commonAncestorContainer)
		? getSerializedOffset(input, range.startContainer, range.startOffset, { display: true })
		: text.length;
	return { text, anchor: caret, caret };
}

function normalizeEmptyEditor(editor) {
	if (!editor.isContentEditable) {
		return;
	}
	if (!editor.querySelector("img") && serializeChatInputNode(editor) === "") {
		if (editor.childNodes.length > 0) {
			editor.replaceChildren();
		}
	}
}

function ensureTrailingNewlinePlaceholder(editor) {
	if (!editor.isContentEditable) {
		return;
	}
	if (!serializeChatInputNode(editor).endsWith("\n")) {
		return;
	}
	const last = editor.lastChild;
	if (last?.nodeType === Node.TEXT_NODE && last.textContent === NEWLINE_PLACEHOLDER) {
		return;
	}
	if (last?.nodeType === Node.TEXT_NODE) {
		const text = last.textContent ?? "";
		if (text.endsWith(NEWLINE_PLACEHOLDER) && serializeChatInputNode(last).endsWith("\n")) {
			return;
		}
	}
	editor.appendChild(editor.ownerDocument.createTextNode(NEWLINE_PLACEHOLDER));
}

function getSelectionInside(editor) {
	const selection = editor.ownerDocument?.getSelection?.();
	if (!selection || selection.rangeCount === 0) {
		return null;
	}
	const range = selection.getRangeAt(0);
	if (!editor.contains(range.commonAncestorContainer)) {
		return null;
	}
	return { selection, range };
}

function saveSelectionRange(editor) {
	const current = getSelectionInside(editor);
	if (current) {
		savedRanges.set(editor, current.range.cloneRange());
	}
}

function setCollapsedSelection(editor, node, offset) {
	const doc = editor.ownerDocument;
	const selection = doc?.getSelection?.();
	const range = doc.createRange();
	range.setStart(node, offset);
	range.collapse(true);
	if (selection) {
		if (typeof selection.collapse === "function") {
			selection.collapse(node, offset);
		} else {
			selection.removeAllRanges();
			selection.addRange(range);
		}
	}
	savedRanges.set(editor, range.cloneRange());
	return range;
}

function countAnchorsBefore(text, offset) {
	let count = 0;
	const limit = Math.min(offset, text.length);
	for (let i = 0; i < limit; i++) {
		if (text[i] === CARET_ANCHOR) {
			count++;
		}
	}
	return count;
}

function syncEmojiCaretAnchors(editor) {
	if (!editor.isContentEditable) {
		return;
	}

	const doc = editor.ownerDocument;
	const current = getSelectionInside(editor);
	let startContainer = current?.range.startContainer ?? null;
	let startOffset = current?.range.startOffset ?? 0;
	let endContainer = current?.range.endContainer ?? null;
	let endOffset = current?.range.endOffset ?? 0;
	let selectionDirty = false;

	for (const node of Array.from(editor.childNodes)) {
		if (node.nodeType !== Node.TEXT_NODE) {
			continue;
		}
		const text = node.textContent ?? "";
		if (text.includes(CARET_ANCHOR) && text !== CARET_ANCHOR) {
			if (startContainer === node) {
				startOffset -= countAnchorsBefore(text, startOffset);
				selectionDirty = true;
			}
			if (endContainer === node) {
				endOffset -= countAnchorsBefore(text, endOffset);
				selectionDirty = true;
			}
			node.textContent = text.replace(/\u200B/g, "");
		}
	}

	for (const node of Array.from(editor.childNodes)) {
		if (isCaretAnchorNode(node) && !isEmojiImg(node.previousSibling)) {
			const idx = Array.prototype.indexOf.call(editor.childNodes, node);
			if (startContainer === node) {
				startContainer = editor;
				startOffset = idx;
				selectionDirty = true;
			}
			if (endContainer === node) {
				endContainer = editor;
				endOffset = idx;
				selectionDirty = true;
			}
			node.remove();
		}
	}

	for (const node of Array.from(editor.childNodes)) {
		if (!isEmojiImg(node)) {
			continue;
		}
		const next = node.nextSibling;
		if (!next || next.nodeType !== Node.TEXT_NODE || next.textContent === "") {
			let anchor = next;
			if (anchor && anchor.nodeType === Node.TEXT_NODE) {
				anchor.textContent = CARET_ANCHOR;
			} else {
				anchor = doc.createTextNode(CARET_ANCHOR);
				node.after(anchor);
			}
			const afterImgIdx = Array.prototype.indexOf.call(editor.childNodes, node) + 1;
			if (startContainer === editor && startOffset === afterImgIdx && endContainer === editor && endOffset === afterImgIdx) {
				startContainer = anchor;
				startOffset = 1;
				endContainer = anchor;
				endOffset = 1;
				selectionDirty = true;
			}
		}
	}

	if (selectionDirty && current) {
		const nextRange = doc.createRange();
		nextRange.setStart(startContainer, startOffset);
		nextRange.setEnd(endContainer, endOffset);
		if (
			startContainer === endContainer &&
			startOffset === endOffset &&
			typeof current.selection.collapse === "function"
		) {
			current.selection.collapse(startContainer, startOffset);
		} else {
			current.selection.removeAllRanges();
			current.selection.addRange(nextRange);
		}
		savedRanges.set(editor, nextRange.cloneRange());
	}

	normalizeEmptyEditor(editor);
}

function normalizeAnchorSelection(editor) {
	const current = getSelectionInside(editor);
	if (!current || !current.range.collapsed) {
		return;
	}
	const { startContainer, startOffset } = current.range;
	if (isCaretAnchorNode(startContainer) && startOffset === 0) {
		setCollapsedSelection(editor, startContainer, 1);
		return;
	}
	if (startContainer === editor && startOffset > 0) {
		const prev = editor.childNodes[startOffset - 1];
		const next = editor.childNodes[startOffset];
		if (isEmojiImg(prev) && isCaretAnchorNode(next)) {
			setCollapsedSelection(editor, next, 1);
		}
	}
}

function getTargetRange(editor) {
	const current = getSelectionInside(editor);
	if (current) {
		return { selection: current.selection, range: current.range };
	}

	const selection = editor.ownerDocument?.getSelection?.();
	const saved = savedRanges.get(editor);
	if (saved && editor.contains(saved.commonAncestorContainer)) {
		return { selection, range: saved.cloneRange() };
	}

	const range = editor.ownerDocument.createRange();
	range.selectNodeContents(editor);
	range.collapse(false);
	return { selection, range };
}

function getSelectionLengthInEditor(editor, range) {
	if (!range || range.collapsed) {
		return 0;
	}
	return serializeChatInputNode(range.cloneContents()).length;
}

function insertPlainTextAtRange(editor, text, maxLength, overrideRange = null) {
	const resolved = getTargetRange(editor);
	const selection = resolved.selection;
	const range = (overrideRange && editor.contains(overrideRange.commonAncestorContainer))
		? overrideRange.cloneRange()
		: resolved.range;
	const currentLen = serializeChatInputNode(editor).length;
	const selectedLen = getSelectionLengthInEditor(editor, range);
	const remaining = Number.isFinite(maxLength) ? maxLength - (currentLen - selectedLen) : Infinity;

	const safeText = remaining <= 0
		? ""
		: (Number.isFinite(remaining) ? text.slice(0, remaining) : text);

	if (!safeText && range.collapsed) {
		return;
	}

	range.deleteContents();
	if (safeText) {
		const textNode = editor.ownerDocument.createTextNode(safeText);
		range.insertNode(textNode);
		range.setStart(textNode, safeText.length);
		range.collapse(true);
	}

	if (selection) {
		selection.removeAllRanges();
		selection.addRange(range);
	}
	savedRanges.set(editor, range.cloneRange());
	normalizeEmptyEditor(editor);
	ensureTrailingNewlinePlaceholder(editor);
	editor.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Upgrade a plain <input> chat element into a contenteditable rich chat input
 * while preserving `id`, `value`, `disabled`, `placeholder`, and `maxLength`
 * compatibility for existing controllers.
 *
 * @param {HTMLInputElement|HTMLElement} inputEl
 * @param {{ maxLength?: number }} [options]
 * @returns {HTMLElement}
 */
export function upgradeChatInputElement(inputEl, options = {}) {
	if (!inputEl || inputEl.isContentEditable) {
		return inputEl;
	}

	const doc = inputEl.ownerDocument;
	const maxLengthAttr = Number(inputEl.getAttribute("maxlength"));
	const maxLength = Number.isFinite(options.maxLength)
		? options.maxLength
		: (Number.isFinite(maxLengthAttr) && maxLengthAttr > 0 ? maxLengthAttr : 500);

	const editor = doc.createElement("div");
	if (inputEl.id) editor.id = inputEl.id;
	editor.className = [inputEl.className, "chat-input"].filter(Boolean).join(" ");
	editor.dataset.richChatInput = "true";
	editor.setAttribute("role", "textbox");
	editor.setAttribute("aria-multiline", window.matchMedia("(hover: hover) and (pointer: fine)").matches ? "true" : "false");
	editor.setAttribute("spellcheck", "true");

	if (inputEl.dataset.i18nPlaceholder) {
		editor.dataset.i18nPlaceholder = inputEl.dataset.i18nPlaceholder;
	}
	if (inputEl.dataset.i18nAriaLabel) {
		editor.dataset.i18nAriaLabel = inputEl.dataset.i18nAriaLabel;
	}
	const ariaLabel = inputEl.getAttribute("aria-label");
	if (ariaLabel) {
		editor.setAttribute("aria-label", ariaLabel);
	}
	const initialPlaceholder = inputEl.placeholder || inputEl.getAttribute("placeholder") || "";
	editor.setAttribute("data-placeholder", initialPlaceholder);

	let isDisabled = !!inputEl.disabled;

	const syncDisabledState = () => {
		editor.contentEditable = isDisabled ? "false" : "true";
		editor.tabIndex = isDisabled ? -1 : 0;
		editor.setAttribute("aria-disabled", String(isDisabled));
		editor.classList.toggle("is-disabled", isDisabled);
	};

	Object.defineProperties(editor, {
		value: {
			configurable: true,
			get() {
				return serializeChatInputNode(editor);
			},
			set(nextValue) {
				const str = nextValue == null ? "" : String(nextValue);
				editor.replaceChildren();
				if (str) {
					editor.appendChild(doc.createTextNode(str));
				}
				ensureTrailingNewlinePlaceholder(editor);
				savedRanges.delete(editor);
			},
		},
		disabled: {
			configurable: true,
			get() {
				return isDisabled;
			},
			set(nextDisabled) {
				isDisabled = !!nextDisabled;
				syncDisabledState();
			},
		},
		placeholder: {
			configurable: true,
			get() {
				return editor.getAttribute("data-placeholder") ?? "";
			},
			set(nextPlaceholder) {
				editor.setAttribute("data-placeholder", nextPlaceholder == null ? "" : String(nextPlaceholder));
			},
		},
		maxLength: {
			configurable: true,
			get() {
				return maxLength;
			},
		},
	});

	syncDisabledState();
	if (inputEl.value) {
		editor.value = inputEl.value;
	}
	ensureTrailingNewlinePlaceholder(editor);

	for (const eventName of ["keyup", "mouseup", "pointerup", "focus"]) {
		editor.addEventListener(eventName, () => {
			normalizeAnchorSelection(editor);
			saveSelectionRange(editor);
		});
	}
	doc.addEventListener("selectionchange", () => {
		if (doc.activeElement === editor) {
			saveSelectionRange(editor);
		}
	});

	editor.addEventListener("beforeinput", (event) => {
		if (isDisabled) {
			event.preventDefault();
			return;
		}
		if (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak") {
			event.preventDefault();
			return;
		}
		if (
			Number.isFinite(maxLength) &&
			(event.inputType === "insertText" || event.inputType === "insertReplacementText")
		) {
			const incoming = event.data ?? "";
			const current = getSelectionInside(editor);
			const selectedLen = getSelectionLengthInEditor(editor, current?.range);
			const nextLen = serializeChatInputNode(editor).length - selectedLen + incoming.length;
			if (nextLen > maxLength) {
				event.preventDefault();
			}
		}
	});

	editor.addEventListener("input", () => {
		syncEmojiCaretAnchors(editor);
		ensureTrailingNewlinePlaceholder(editor);
		saveSelectionRange(editor);
	});

	editor.addEventListener("keydown", (event) => {
		if (event.defaultPrevented) {
			return;
		}
		if (event.key === "Enter" && !event.isComposing) {
			event.preventDefault();
			const multiline = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
			if (event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && multiline) {
				insertPlainTextAtRange(editor, "\n", maxLength);
				return;
			}
			if (!event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
				editor.closest("form")?.requestSubmit();
			}
			return;
		}

		if (event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
			return;
		}

		if (event.key === "ArrowLeft") {
			const current = getSelectionInside(editor);
			if (!current || !current.range.collapsed) return;
			const { startContainer, startOffset } = current.range;
			let img = null;
			if (isCaretAnchorNode(startContainer) && isEmojiImg(startContainer.previousSibling)) {
				img = startContainer.previousSibling;
			} else if (startContainer === editor && startOffset > 0 && isEmojiImg(editor.childNodes[startOffset - 1])) {
				img = editor.childNodes[startOffset - 1];
			}
			if (img) {
				event.preventDefault();
				const prev = img.previousSibling;
				if (prev && prev.nodeType === Node.TEXT_NODE) {
					setCollapsedSelection(editor, prev, prev.textContent?.length ?? 0);
				} else {
					const idx = Array.prototype.indexOf.call(editor.childNodes, img);
					setCollapsedSelection(editor, editor, idx);
				}
			}
		} else if (event.key === "ArrowRight") {
			const current = getSelectionInside(editor);
			if (!current || !current.range.collapsed) return;
			const { startContainer, startOffset } = current.range;
			let img = null;
			if (startContainer.nodeType === Node.TEXT_NODE && startOffset === (startContainer.textContent?.length ?? 0)) {
				if (isEmojiImg(startContainer.nextSibling)) {
					img = startContainer.nextSibling;
				}
			} else if (startContainer === editor && isEmojiImg(editor.childNodes[startOffset])) {
				img = editor.childNodes[startOffset];
			}
			if (img) {
				event.preventDefault();
				const next = img.nextSibling;
				if (next && next.nodeType === Node.TEXT_NODE) {
					setCollapsedSelection(editor, next, isCaretAnchorNode(next) ? 1 : 0);
				} else {
					const idx = Array.prototype.indexOf.call(editor.childNodes, img) + 1;
					setCollapsedSelection(editor, editor, idx);
				}
			}
		} else if (event.key === "Backspace") {
			const current = getSelectionInside(editor);
			if (!current || !current.range.collapsed) return;
			const { startContainer } = current.range;
			if (isCaretAnchorNode(startContainer) && isEmojiImg(startContainer.previousSibling)) {
				event.preventDefault();
				const img = startContainer.previousSibling;
				const prev = img.previousSibling;
				const imgIdx = Array.prototype.indexOf.call(editor.childNodes, img);
				img.remove();
				startContainer.remove();
				if (prev && prev.nodeType === Node.TEXT_NODE) {
					setCollapsedSelection(editor, prev, prev.textContent?.length ?? 0);
				} else {
					setCollapsedSelection(editor, editor, imgIdx);
				}
				editor.dispatchEvent(new Event("input", { bubbles: true }));
			}
		}
	});

	editor.addEventListener("paste", (event) => {
		event.preventDefault();
		if (isDisabled) return;
		const plain = (event.clipboardData?.getData("text/plain") ?? "").replace(/[\r\n]+/g, " ");
		insertPlainTextAtRange(editor, plain, maxLength);
	});

	const handleCopyOrCut = (event, isCut) => {
		const current = getSelectionInside(editor);
		if (!current || current.range.collapsed) {
			return;
		}
		const text = serializeChatInputNode(current.range.cloneContents());
		event.preventDefault();
		event.clipboardData?.setData("text/plain", text);
		if (isCut && !isDisabled) {
			current.range.deleteContents();
			current.range.collapse(true);
			savedRanges.set(editor, current.range.cloneRange());
			normalizeEmptyEditor(editor);
			editor.dispatchEvent(new Event("input", { bubbles: true }));
		}
	};

	editor.addEventListener("copy", (event) => handleCopyOrCut(event, false));
	editor.addEventListener("cut", (event) => handleCopyOrCut(event, true));
	editor.addEventListener("drop", (event) => event.preventDefault());

	inputEl.replaceWith(editor);
	return editor;
}

/**
 * Inspect text directly before the caret for an active `:query` emoji autocomplete token.
 *
 * @param {HTMLElement|HTMLInputElement|HTMLTextAreaElement} inputEl
 * @returns {{ query: string, range?: Range, startOffset?: number, endOffset?: number } | null}
 */
export function getEmojiQueryAtCaret(inputEl) {
	if (!inputEl || inputEl.disabled) {
		return null;
	}

	if (inputEl.isContentEditable) {
		const current = getSelectionInside(inputEl);
		if (!current || !current.range.collapsed) {
			return null;
		}

		const { range } = current;
		let cursorNode = range.startContainer;
		let cursorOffset = range.startOffset;

		if (cursorNode.nodeType === Node.ELEMENT_NODE) {
			if (cursorOffset === 0) {
				return null;
			}
			const prev = cursorNode.childNodes[cursorOffset - 1];
			if (!prev || prev.nodeType !== Node.TEXT_NODE) {
				return null;
			}
			cursorNode = prev;
			cursorOffset = prev.textContent?.length ?? 0;
		}

		if (cursorNode.nodeType !== Node.TEXT_NODE) {
			return null;
		}

		// Collect contiguous text nodes immediately preceding the caret (stopping at <img> or elements).
		const segments = [];
		const firstText = (cursorNode.textContent ?? "").slice(0, cursorOffset);
		segments.unshift({ node: cursorNode, text: firstText });

		let walk = cursorNode.previousSibling;
		while (walk && walk.nodeType === Node.TEXT_NODE) {
			segments.unshift({ node: walk, text: walk.textContent ?? "" });
			walk = walk.previousSibling;
		}

		let combined = "";
		const offsets = [];
		for (const seg of segments) {
			const start = combined.length;
			combined += seg.text;
			offsets.push({ node: seg.node, start, end: combined.length });
		}

		const match = combined.match(EMOJI_QUERY_REGEX);
		if (!match) {
			return null;
		}

		const query = match[1];
		const tokenStartInCombined = combined.length - query.length - 1;
		const startSeg = offsets.find((seg) => tokenStartInCombined >= seg.start && tokenStartInCombined < seg.end);
		if (!startSeg) {
			return null;
		}

		const matchRange = inputEl.ownerDocument.createRange();
		matchRange.setStart(startSeg.node, tokenStartInCombined - startSeg.start);
		matchRange.setEnd(range.startContainer, range.startOffset);
		return { query, range: matchRange };
	}

	const start = inputEl.selectionStart;
	const end = inputEl.selectionEnd;
	if (typeof start !== "number" || start !== end) {
		return null;
	}

	const before = (inputEl.value ?? "").slice(0, start);
	const match = before.match(EMOJI_QUERY_REGEX);
	if (!match) {
		return null;
	}

	const query = match[1];
	return {
		query,
		startOffset: start - query.length - 1,
		endOffset: start,
	};
}

/**
 * Insert an emoji into the chat input box.
 *
 * Inserts an emoji <img> when the chat input is contenteditable and an image URL
 * is available; otherwise inserts `:${emojiName}:` as plain text.
 *
 * @param {HTMLElement|HTMLInputElement|HTMLTextAreaElement} inputEl
 * @param {string} emojiName
 * @param {string|null} emojiUrl
 * @param {{ range?: Range, startOffset?: number, endOffset?: number }|null} [replaceMatch]
 * @returns {boolean}
 */
export function insertEmojiIntoInput(inputEl, emojiName, emojiUrl, replaceMatch = null) {
	if (!inputEl || inputEl.disabled || !emojiName) {
		return false;
	}

	const fallbackToken = `:${emojiName}:`;
	const maxLength = Number.isFinite(inputEl.maxLength) && inputEl.maxLength > 0
		? inputEl.maxLength
		: Infinity;

	if (inputEl.isContentEditable && emojiUrl) {
		const doc = inputEl.ownerDocument;
		let targetRange = null;
		let selection = doc.getSelection?.() ?? null;

		if (replaceMatch?.range && inputEl.contains(replaceMatch.range.commonAncestorContainer)) {
			targetRange = replaceMatch.range.cloneRange();
		} else {
			const resolved = getTargetRange(inputEl);
			selection = resolved.selection;
			targetRange = resolved.range;
		}

		const currentLen = serializeChatInputNode(inputEl).length;
		const replacedLen = getSelectionLengthInEditor(inputEl, targetRange);
		if (currentLen - replacedLen + fallbackToken.length > maxLength) {
			return false;
		}

		targetRange.deleteContents();

		const img = doc.createElement("img");
		img.className = "chat-emoji chat-input-emoji";
		img.src = emojiUrl;
		img.alt = fallbackToken;
		img.title = fallbackToken;
		img.dataset.emoji = emojiName;
		img.draggable = false;

		targetRange.insertNode(img);

		let anchor = img.nextSibling;
		if (!anchor || anchor.nodeType !== Node.TEXT_NODE || anchor.textContent === "") {
			if (anchor && anchor.nodeType === Node.TEXT_NODE) {
				anchor.textContent = CARET_ANCHOR;
			} else {
				anchor = doc.createTextNode(CARET_ANCHOR);
				img.after(anchor);
			}
		}

		const nextCaretOffset = isCaretAnchorNode(anchor) ? 1 : 0;
		inputEl.focus({ preventScroll: true });
		setCollapsedSelection(inputEl, anchor, nextCaretOffset);
		syncEmojiCaretAnchors(inputEl);
		inputEl.dispatchEvent(new Event("input", { bubbles: true }));
		return true;
	}

	// Plain text fallback for <input>/<textarea> or when an image URL is unavailable.
	const value = inputEl.value ?? "";
	const hasReplaceOffsets =
		typeof replaceMatch?.startOffset === "number" &&
		typeof replaceMatch?.endOffset === "number";

	const start = hasReplaceOffsets
		? replaceMatch.startOffset
		: (typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : value.length);
	const end = hasReplaceOffsets
		? replaceMatch.endOffset
		: (typeof inputEl.selectionEnd === "number" ? inputEl.selectionEnd : value.length);

	const replacedLen = end - start;
	if (value.length - replacedLen + fallbackToken.length > maxLength) {
		return false;
	}

	if (inputEl.isContentEditable) {
		insertPlainTextAtRange(inputEl, fallbackToken, maxLength, replaceMatch?.range ?? null);
		inputEl.focus({ preventScroll: true });
		return true;
	}

	inputEl.value = value.slice(0, start) + fallbackToken + value.slice(end);
	const nextCaret = start + fallbackToken.length;
	if (typeof inputEl.setSelectionRange === "function") {
		inputEl.setSelectionRange(nextCaret, nextCaret);
	}
	inputEl.focus({ preventScroll: true });
	inputEl.dispatchEvent(new Event("input", { bubbles: true }));
	return true;
}
