import { buildEmojiImageUrl, fetchEmojiIndex } from "./api-emojis.js";
import { RECENT_EMOJIS_LIMIT, STORAGE_KEY_RECENT_EMOJIS } from "./config.js";
import { loadItem, saveItem } from "./storage.js";
import {
	SPRITE_EMOJI_MARK, SPRITE_EMOJI_PENDING, parseSpriteEmojiName, spriteEmojiUrlNow, loadSpriteEmoji, openSpritePickerAt,
	fitSpriteEmojisIn
} from "./sprite-emojis.js";

// `:name:`, or `:#{sheet}{index}:` for a sprite (see sprite-emojis.js; a sheet name may have spaces)
const EMOJI_TOKEN_REGEX = /:(#[^:\r\n]{1,70}|[^\s:]+):/g;

/**
 * Parse the raw /api/emoji/index payload into lookup maps and sorted category lists.
 *
 * Excludes the "all" key from rendered categories and uses it as the flat lookup.
 *
 * @param {Record<string, Record<string, string>>|null|undefined} indexData
 * @returns {{
 *   allMap: Map<string, string>,
 *   categories: Array<{ name: string, emojis: Array<{ name: string, url: string }> }>,
 *   allEntries: Array<{ name: string, url: string }>
 * }}
 */
export function parseEmojiIndex(indexData) {
	const allMap = new Map();
	const categories = [];

	if (!indexData || typeof indexData !== "object") {
		return { allMap, categories, allEntries: [] };
	}

	if (indexData.all && typeof indexData.all === "object") {
		for (const [name, relativePath] of Object.entries(indexData.all)) {
			const url = buildEmojiImageUrl(relativePath);
			if (name && url) {
				allMap.set(name, url);
			}
		}
	}

	const categoryNames = Object.keys(indexData)
		.filter((key) => key !== "all")
		.sort((a, b) => a.localeCompare(b));

	for (const categoryName of categoryNames) {
		const rawCategory = indexData[categoryName];
		if (!rawCategory || typeof rawCategory !== "object") {
			continue;
		}

		const emojis = [];
		const emojiNames = Object.keys(rawCategory).sort((a, b) => a.localeCompare(b));
		for (const emojiName of emojiNames) {
			const url = buildEmojiImageUrl(rawCategory[emojiName]);
			if (!emojiName || !url) {
				continue;
			}
			emojis.push({ name: emojiName, url });
			if (!allMap.has(emojiName)) {
				allMap.set(emojiName, url);
			}
		}

		if (emojis.length > 0) {
			categories.push({ name: categoryName, emojis });
		}
	}

	const allEntries = Array.from(allMap.entries())
		.sort((a, b) => a[0].localeCompare(b[0]))
		.map(([name, url]) => ({ name, url }));

	return { allMap, categories, allEntries };
}

/**
 * Split a message into plain-text and valid-emoji tokens.
 *
 * Unknown :name: sequences are kept as plain text, and a trailing colon on an
 * unknown sequence can still open a following valid emoji (e.g. `:nope:ok:`).
 *
 * @param {string} text
 * @param {(name: string) => string|null|undefined} lookupUrl
 * @returns {Array<{ type: "text", value: string } | { type: "emoji", name: string, url: string }>}
 */
export function tokenizeEmojiText(text, lookupUrl) {
	if (typeof text !== "string" || text.length === 0) {
		return [];
	}

	const tokens = [];
	const regex = new RegExp(EMOJI_TOKEN_REGEX.source, "g");
	let cursor = 0;
	let match;

	const pushText = (value) => {
		if (!value) return;
		const last = tokens[tokens.length - 1];
		if (last && last.type === "text") {
			last.value += value;
		} else {
			tokens.push({ type: "text", value });
		}
	};

	while ((match = regex.exec(text)) !== null) {
		const name = match[1];
		const url = typeof lookupUrl === "function" ? lookupUrl(name) : null;

		if (url) {
			if (match.index > cursor) {
				pushText(text.slice(cursor, match.index));
			}
			tokens.push({ type: "emoji", name, url });
			cursor = regex.lastIndex;
		} else {
			// Do not consume the closing colon so `:unknown:valid:` can still match `:valid:`.
			const endBeforeClosingColon = match.index + match[0].length - 1;
			pushText(text.slice(cursor, endBeforeClosingColon));
			cursor = endBeforeClosingColon;
			regex.lastIndex = endBeforeClosingColon;
		}
	}

	if (cursor < text.length) {
		pushText(text.slice(cursor));
	}

	return tokens;
}

/**
 * Render message text into a DOM element, turning known `:emojiName:` tokens into <img> elements.
 *
 * @param {HTMLElement} container
 * @param {string} text
 * @param {EmojiRegistry|null|undefined} registry
 */
export function appendMessageWithEmojis(container, text, registry) {
	container.replaceChildren();
	container.classList.remove("message-text--emojis-only", "message-text--single-emoji");

	const tokens = tokenizeEmojiText(text, (name) => {
		if (name.startsWith(SPRITE_EMOJI_MARK)) {
			const sprite = parseSpriteEmojiName(name);
			return sprite ? (spriteEmojiUrlNow(sprite.sheet, sprite.index) ?? SPRITE_EMOJI_PENDING) : null;
		}
		return registry?.getUrl(name) ?? null;
	});
	if (tokens.length === 0) {
		container.textContent = text;
		return;
	}

	let emojiCount = 0;
	let hasNonWhitespaceText = false;
	const fragment = document.createDocumentFragment();
	for (const token of tokens) {
		if (token.type === "emoji") {
			emojiCount++;
			const img = document.createElement("img");
			img.className = "chat-emoji";
			img.src = token.url;
			img.alt = `:${token.name}:`;
			img.title = `:${token.name}:`;
			img.loading = "lazy";
			img.decoding = "async";
			const sprite = parseSpriteEmojiName(token.name);
			if (sprite) showSpriteEmoji(img, sprite, container);
			fragment.appendChild(img);
		} else {
			if (token.value.trim().length > 0) {
				hasNonWhitespaceText = true;
			}
			fragment.appendChild(document.createTextNode(token.value));
		}
	}

	if (emojiCount === 1 && !hasNonWhitespaceText) {
		container.classList.add("message-text--single-emoji");
	} else if (emojiCount > 1 && !hasNonWhitespaceText) {
		container.classList.add("message-text--emojis-only");
	}

	container.appendChild(fragment);
}

/**
 * A sprite in a message: its picture once the sheet is loaded (the plain text when there is no
 * such sprite), and a click opens the sprite picker searching its sheet.
 */
function showSpriteEmoji(img, sprite, container) {
	img.classList.add("chat-sprite-emoji");
	img.loading = "eager";
	img.title = `${sprite.sheet} #${sprite.index}`;
	img.setAttribute("role", "button");
	img.tabIndex = 0;
	const open = (event) => {
		event.preventDefault();
		event.stopPropagation();
		openSpritePickerAt(sprite.sheet);
	};
	img.addEventListener("click", open);
	img.addEventListener("keydown", (event) => {
		if (event.key === "Enter" || event.key === " ") open(event);
	});
	if (img.getAttribute("src") !== SPRITE_EMOJI_PENDING) return;
	void loadSpriteEmoji(sprite.sheet, sprite.index).then((url) => {
		if (url) {
			img.src = url;
			return;
		}
		// Not a sprite of this game: the text as it was written
		img.replaceWith(document.createTextNode(img.alt));
		container.normalize();
		if (container.querySelector(".chat-emoji") === null || /\S/.test(container.textContent)) {
			container.classList.remove("message-text--emojis-only", "message-text--single-emoji");
			// The other sprites' box got smaller
			fitSpriteEmojisIn(container);
		}
	});
}

/**
 * Manages the emoji catalog, search, and locally persisted recent emojis.
 */
export class EmojiRegistry {
	#allMap = new Map();
	#categories = [];
	#allEntries = [];
	#loaded = false;
	#loadPromise = null;
	#fetchIndex;
	#loadStorage;
	#saveStorage;
	#recentLimit;

	constructor(options = {}) {
		this.#fetchIndex = options.fetchIndex ?? fetchEmojiIndex;
		this.#loadStorage = options.loadStorage ?? loadItem;
		this.#saveStorage = options.saveStorage ?? saveItem;
		this.#recentLimit = options.recentLimit ?? RECENT_EMOJIS_LIMIT;
	}

	get isLoaded() {
		return this.#loaded;
	}

	get ready() {
		if (!this.#loadPromise) {
			return this.load();
		}
		return this.#loadPromise;
	}

	async load() {
		if (this.#loadPromise) {
			return this.#loadPromise;
		}

		this.#loadPromise = (async () => {
			try {
				const raw = await this.#fetchIndex();
				const parsed = parseEmojiIndex(raw);
				this.#allMap = parsed.allMap;
				this.#categories = parsed.categories;
				this.#allEntries = parsed.allEntries;
			} catch (error) {
				console.warn("Could not load emoji index:", error);
				this.#allMap = new Map();
				this.#categories = [];
				this.#allEntries = [];
			} finally {
				this.#loaded = true;
			}
		})();

		return this.#loadPromise;
	}

	has(name) {
		return this.#allMap.has(name);
	}

	getUrl(name) {
		return this.#allMap.get(name) ?? null;
	}

	getCategories() {
		return this.#categories;
	}

	getAllEntries() {
		return this.#allEntries;
	}

	/**
	 * Load recently used emoji names from localStorage, filtered to valid emojis.
	 *
	 * @returns {Array<{ name: string, url: string }>}
	 */
	getRecentEmojis() {
		const raw = this.#loadStorage(STORAGE_KEY_RECENT_EMOJIS);
		if (!raw) {
			return [];
		}

		let parsed;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return [];
		}

		if (!Array.isArray(parsed)) {
			return [];
		}

		const seen = new Set();
		const recent = [];
		for (const item of parsed) {
			if (typeof item !== "string" || seen.has(item)) {
				continue;
			}
			const url = this.getUrl(item);
			if (!url) {
				continue;
			}
			seen.add(item);
			recent.push({ name: item, url });
			if (recent.length >= this.#recentLimit) {
				break;
			}
		}
		return recent;
	}

	/**
	 * Record an emoji as most recently used and persist locally.
	 *
	 * @param {string} name
	 */
	recordEmojiUse(name) {
		if (typeof name !== "string" || !name || (this.#loaded && !this.#allMap.has(name))) {
			return;
		}

		let existing = [];
		const raw = this.#loadStorage(STORAGE_KEY_RECENT_EMOJIS);
		if (raw) {
			try {
				const parsed = JSON.parse(raw);
				if (Array.isArray(parsed)) {
					existing = parsed.filter((item) => typeof item === "string" && item !== name);
				}
			} catch {
				existing = [];
			}
		}

		const updated = [name, ...existing].slice(0, this.#recentLimit);
		this.#saveStorage(STORAGE_KEY_RECENT_EMOJIS, JSON.stringify(updated));
	}

	/**
	 * Record any valid `:emojiName:` tokens present in a sent message.
	 *
	 * @param {string} message
	 */
	recordEmojisInMessage(message) {
		if (typeof message !== "string" || !message.includes(":")) {
			return;
		}
		const tokens = tokenizeEmojiText(message, (name) => this.getUrl(name));
		for (const token of tokens) {
			if (token.type === "emoji") {
				this.recordEmojiUse(token.name);
			}
		}
	}

	/**
	 * Search emojis by partial name (case-insensitive).
	 * Prefix matches appear before substring matches.
	 *
	 * @param {string} query
	 * @param {number} [limit=24]
	 * @returns {Array<{ name: string, url: string }>}
	 */
	searchEmojis(query, limit = 24) {
		if (typeof query !== "string" || query.length === 0) {
			return [];
		}

		const needle = query.toLowerCase();
		const prefixMatches = [];
		const substringMatches = [];

		for (const entry of this.#allEntries) {
			const lower = entry.name.toLowerCase();
			if (lower.startsWith(needle)) {
				prefixMatches.push(entry);
			} else if (lower.includes(needle)) {
				substringMatches.push(entry);
			}
		}

		return [...prefixMatches, ...substringMatches].slice(0, limit);
	}
}
