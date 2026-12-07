const savedRanges = new WeakMap();

const EMOJI_QUERY_REGEX = /(?:^|[\s\u00a0]):([^\s:\u00a0]+)$/;

/**
 * Serialize a DOM node inside the rich chat input into plain text,
 * converting emoji <img> nodes into `:${emojiName}:`.
 *
 * @param {Node} node
 * @returns {string}
 */
export function serializeChatInputNode(node) {
	if (!node) {
		return "";
	}

	if (node.nodeType === Node.TEXT_NODE) {
		return (node.textContent ?? "").replace(/\u00a0/g, " ");
	}

	if (node.nodeType === Node.ELEMENT_NODE) {
		const el = /** @type {HTMLElement} */ (node);
		if (el.tagName === "IMG" && el.dataset?.emoji) {
			return `:${el.dataset.emoji}:`;
		}
		if (el.tagName === "BR") {
			return "";
		}
	}

	let result = "";
	for (const child of node.childNodes) {
		result += serializeChatInputNode(child);
	}
	return result;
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
		range.setStartAfter(textNode);
		range.collapse(true);
	}

	if (selection) {
		selection.removeAllRanges();
		selection.addRange(range);
	}
	savedRanges.set(editor, range.cloneRange());
	normalizeEmptyEditor(editor);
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
	editor.setAttribute("role", "textbox");
	editor.setAttribute("aria-multiline", "false");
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

	if (inputEl.value) {
		editor.value = inputEl.value;
	}
	syncDisabledState();

	for (const eventName of ["keyup", "mouseup", "focus", "input"]) {
		editor.addEventListener(eventName, () => saveSelectionRange(editor));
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
		normalizeEmptyEditor(editor);
	});

	editor.addEventListener("keydown", (event) => {
		if (event.key === "Enter" && !event.isComposing) {
			event.preventDefault();
			if (!event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
				editor.closest("form")?.requestSubmit();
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
		targetRange.setStartAfter(img);
		targetRange.collapse(true);

		if (selection) {
			selection.removeAllRanges();
			selection.addRange(targetRange);
		}
		savedRanges.set(inputEl, targetRange.cloneRange());
		inputEl.focus({ preventScroll: true });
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
