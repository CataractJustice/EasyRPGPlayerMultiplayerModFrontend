import { getEmojiQueryAtCaret, insertEmojiIntoInput } from "./chat-input.js";
import { t, onLanguageChange } from "./i18n.js";
import { SPRITE_EMOJI_MARK, searchSpriteEmojis } from "./sprite-emojis.js";

const SEARCH_MAX_RESULTS = 24;

/**
 * Controls the chat emoji selector popup and `:name` autocomplete search popup.
 */
export class EmojiPickerController {
	#elements;
	#registry;
	#isPickerOpen = false;
	#isSearchOpen = false;
	#searchResults = [];
	#activeSearchIndex = 0;
	#currentMatch = null;
	#disabled = false;
	#recentSection = null;
	#unsubscribeLang = null;
	// Each search gets a number: an older search that ends late shows nothing
	#searchRun = 0;

	/**
	 * @param {Object} elements
	 * @param {HTMLElement} elements.chatInput
	 * @param {HTMLButtonElement} elements.emojiToggle
	 * @param {HTMLElement} elements.emojiPicker
	 * @param {HTMLElement} elements.emojiSearch
	 * @param {import("./emojis.js").EmojiRegistry} registry
	 */
	constructor(elements, registry) {
		this.#elements = elements;
		this.#registry = registry;

		this.#elements.emojiToggle?.addEventListener("mousedown", (event) => {
			event.preventDefault();
		});
		this.#elements.emojiToggle?.addEventListener("click", () => {
			if (this.#disabled) return;
			if (this.#isPickerOpen) {
				this.closePicker();
			} else {
				void this.openPicker();
			}
		});

		this.#elements.emojiPicker?.addEventListener("mousedown", (event) => {
			if (event.target.closest(".emoji-picker-item")) {
				event.preventDefault();
			}
		});
		this.#elements.emojiPicker?.addEventListener("click", (event) => {
			const item = event.target.closest(".emoji-picker-item");
			if (!item || this.#disabled) return;
			const name = item.dataset.emoji;
			const url = this.#registry.getUrl(name);
			if (!name) return;

			if (insertEmojiIntoInput(this.#elements.chatInput, name, url)) {
				this.#registry.recordEmojiUse(name);
				this.#refreshRecentSection();
			}
		});

		this.#elements.emojiSearch?.addEventListener("mousedown", (event) => {
			if (event.target.closest(".emoji-search-item")) {
				event.preventDefault();
			}
		});
		this.#elements.emojiSearch?.addEventListener("click", (event) => {
			const item = event.target.closest(".emoji-search-item");
			if (!item || this.#disabled) return;
			const index = Number(item.dataset.index);
			if (Number.isInteger(index) && index >= 0 && index < this.#searchResults.length) {
				this.#selectSearchIndex(index);
			}
		});
		this.#elements.emojiSearch?.addEventListener("mousemove", (event) => {
			const item = event.target.closest(".emoji-search-item");
			if (!item) return;
			const index = Number(item.dataset.index);
			if (Number.isInteger(index) && index !== this.#activeSearchIndex) {
				this.#setActiveSearchIndex(index, false);
			}
		});

		this.#elements.chatInput?.addEventListener("input", () => this.#updateSearch());
		this.#elements.chatInput?.addEventListener("click", () => this.#updateSearch());
		this.#elements.chatInput?.addEventListener("keyup", (event) => {
			if (
				event.key === "ArrowLeft" ||
				event.key === "ArrowRight" ||
				event.key === "Home" ||
				event.key === "End"
			) {
				this.#updateSearch();
			}
		});

		document.addEventListener("pointerdown", (event) => {
			const target = event.target;
			if (!target) return;
			const inToggle = this.#elements.emojiToggle?.contains(target);
			const inPicker = this.#elements.emojiPicker?.contains(target);
			const inSearch = this.#elements.emojiSearch?.contains(target);
			const inInput = this.#elements.chatInput?.contains(target);

			if (this.#isPickerOpen && !inToggle && !inPicker) {
				this.closePicker();
			}
			if (this.#isSearchOpen && !inSearch && !inInput) {
				this.closeSearch();
			}
		});

		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape" && (this.#isPickerOpen || this.#isSearchOpen)) {
				if (this.#isSearchOpen) {
					this.closeSearch();
				}
				if (this.#isPickerOpen) {
					this.closePicker();
				}
				this.#elements.chatInput?.focus?.();
			}
		});

		this.#unsubscribeLang = onLanguageChange(() => {
			if (this.#isPickerOpen) {
				this.#renderPicker();
			}
		});
	}

	get isPickerOpen() {
		return this.#isPickerOpen;
	}

	get isSearchOpen() {
		return this.#isSearchOpen;
	}

	setDisabled(disabled) {
		this.#disabled = !!disabled;
		if (this.#elements.emojiToggle) {
			this.#elements.emojiToggle.disabled = this.#disabled;
		}
		if (this.#disabled) {
			this.closeAll();
		}
	}

	async openPicker() {
		if (this.#disabled || !this.#elements.emojiPicker) return;
		this.closeSearch();
		this.#isPickerOpen = true;
		this.#elements.emojiPicker.hidden = false;
		this.#elements.emojiToggle?.setAttribute("aria-expanded", "true");

		if (!this.#registry.isLoaded) {
			await this.#registry.ready;
		}
		if (this.#isPickerOpen) {
			this.#renderPicker();
		}
	}

	closePicker() {
		if (!this.#elements.emojiPicker) return;
		this.#isPickerOpen = false;
		this.#elements.emojiPicker.hidden = true;
		this.#elements.emojiToggle?.setAttribute("aria-expanded", "false");
	}

	closeSearch() {
		if (!this.#elements.emojiSearch) return;
		this.#isSearchOpen = false;
		this.#searchResults = [];
		this.#activeSearchIndex = 0;
		this.#currentMatch = null;
		this.#elements.emojiSearch.hidden = true;
		this.#elements.emojiSearch.replaceChildren();
	}

	closeAll() {
		this.closePicker();
		this.closeSearch();
	}

	/**
	 * Handle keydown from the chat input for emoji search & picker navigation.
	 *
	 * @param {KeyboardEvent} event
	 * @returns {boolean} True if the event was consumed.
	 */
	handleInputKeyDown(event) {
		if (this.#isSearchOpen && this.#searchResults.length > 0) {
			if (
				(event.key === "Tab" || event.key === "Enter") &&
				!event.isComposing &&
				!event.shiftKey &&
				!event.ctrlKey &&
				!event.altKey &&
				!event.metaKey
			) {
				event.preventDefault();
				this.#selectSearchIndex(this.#activeSearchIndex);
				return true;
			}
			if (event.key === "ArrowDown" && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
				event.preventDefault();
				this.#setActiveSearchIndex((this.#activeSearchIndex + 1) % this.#searchResults.length);
				return true;
			}
			if (event.key === "ArrowUp" && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
				event.preventDefault();
				this.#setActiveSearchIndex(
					(this.#activeSearchIndex - 1 + this.#searchResults.length) % this.#searchResults.length
				);
				return true;
			}
			if (event.key === "Escape") {
				event.preventDefault();
				this.closeSearch();
				return true;
			}
		}

		if (this.#isPickerOpen && event.key === "Escape") {
			event.preventDefault();
			this.closePicker();
			return true;
		}

		return false;
	}

	#createEmojiButton(emoji) {
		const button = document.createElement("button");
		button.type = "button";
		button.className = "emoji-picker-item";
		button.dataset.emoji = emoji.name;
		button.title = `:${emoji.name}:`;
		button.setAttribute("aria-label", `:${emoji.name}:`);

		const img = document.createElement("img");
		img.src = emoji.url;
		img.alt = `:${emoji.name}:`;
		img.loading = "lazy";
		img.decoding = "async";
		button.appendChild(img);
		return button;
	}

	#buildCategorySection(titleText, emojis, extraClass = "") {
		const section = document.createElement("section");
		section.className = extraClass ? `emoji-category ${extraClass}` : "emoji-category";

		const title = document.createElement("h3");
		title.className = "emoji-category-title";
		title.textContent = titleText;
		section.appendChild(title);

		const grid = document.createElement("div");
		grid.className = "emoji-grid";
		for (const emoji of emojis) {
			grid.appendChild(this.#createEmojiButton(emoji));
		}
		section.appendChild(grid);
		return section;
	}

	#renderPicker() {
		const container = this.#elements.emojiPicker;
		if (!container) return;

		container.replaceChildren();
		this.#recentSection = null;

		const recent = this.#registry.getRecentEmojis();
		const categories = this.#registry.getCategories();

		if (recent.length > 0) {
			this.#recentSection = this.#buildCategorySection(
				t("chat.emoji.recent"),
				recent,
				"emoji-category--recent"
			);
			container.appendChild(this.#recentSection);
		}

		for (const category of categories) {
			container.appendChild(this.#buildCategorySection(category.name, category.emojis));
		}

		if (recent.length === 0 && categories.length === 0) {
			const empty = document.createElement("p");
			empty.className = "emoji-picker-empty";
			empty.textContent = t("chat.emoji.empty");
			container.appendChild(empty);
		}
	}

	#refreshRecentSection() {
		const container = this.#elements.emojiPicker;
		if (!container || !this.#isPickerOpen) return;

		const recent = this.#registry.getRecentEmojis();
		if (recent.length === 0) {
			this.#recentSection?.remove();
			this.#recentSection = null;
			return;
		}

		const prevHeight = this.#recentSection?.offsetHeight ?? 0;
		const nextSection = this.#buildCategorySection(
			t("chat.emoji.recent"),
			recent,
			"emoji-category--recent"
		);

		if (this.#recentSection && this.#recentSection.parentNode === container) {
			this.#recentSection.replaceWith(nextSection);
		} else {
			container.prepend(nextSection);
		}
		this.#recentSection = nextSection;

		// Preserve scroll offset if the user was scrolled below the recent section.
		if (container.scrollTop > 0) {
			const delta = nextSection.offsetHeight - prevHeight;
			if (delta !== 0) {
				container.scrollTop += delta;
			}
		}
	}

	async #updateSearch() {
		if (this.#disabled || !this.#elements.emojiSearch) {
			return;
		}

		const match = getEmojiQueryAtCaret(this.#elements.chatInput);
		const run = ++this.#searchRun;
		if (!match) {
			this.closeSearch();
			return;
		}

		// `:#` searches the sprites (see sprite-emojis.js)
		if (match.query.startsWith(SPRITE_EMOJI_MARK)) {
			const results = await searchSpriteEmojis(match.query.slice(SPRITE_EMOJI_MARK.length), SEARCH_MAX_RESULTS);
			if (run !== this.#searchRun) return;
			const latestMatch = getEmojiQueryAtCaret(this.#elements.chatInput);
			if (!latestMatch || latestMatch.query !== match.query) return;
			this.#renderSearchMatches(latestMatch, results);
			return;
		}

		if (!this.#registry.isLoaded) {
			await this.#registry.ready;
			if (run !== this.#searchRun) return;
			// Re-verify caret state after async load.
			const latestMatch = getEmojiQueryAtCaret(this.#elements.chatInput);
			if (!latestMatch) {
				this.closeSearch();
				return;
			}
			this.#renderSearchMatches(latestMatch);
			return;
		}

		this.#renderSearchMatches(match);
	}

	#renderSearchMatches(match, sprites = null) {
		const results = sprites ?? this.#registry.searchEmojis(match.query, SEARCH_MAX_RESULTS);
		if (results.length === 0) {
			this.closeSearch();
			return;
		}

		this.closePicker();
		this.#currentMatch = match;
		this.#searchResults = results;
		this.#activeSearchIndex = 0;
		this.#isSearchOpen = true;

		const container = this.#elements.emojiSearch;
		container.replaceChildren();

		results.forEach((emoji, index) => {
			const item = document.createElement("button");
			item.type = "button";
			item.className = index === 0 ? "emoji-search-item is-active" : "emoji-search-item";
			item.dataset.index = String(index);
			item.dataset.emoji = emoji.name;
			item.setAttribute("role", "option");
			item.setAttribute("aria-selected", String(index === 0));

			const img = document.createElement("img");
			img.className = sprites ? "chat-emoji chat-sprite-emoji emoji-search-icon" : "chat-emoji emoji-search-icon";
			img.src = emoji.url;
			img.alt = "";
			img.decoding = "async";

			const label = document.createElement("span");
			label.className = "emoji-search-name";
			label.textContent = sprites ? `${emoji.sheet} #${emoji.index}` : `:${emoji.name}:`;

			item.append(img, label);
			container.appendChild(item);
		});

		container.hidden = false;
	}

	#setActiveSearchIndex(index, scrollIntoView = true) {
		const container = this.#elements.emojiSearch;
		if (!container || index < 0 || index >= this.#searchResults.length) {
			return;
		}

		const items = container.querySelectorAll(".emoji-search-item");
		items.forEach((el, i) => {
			const active = i === index;
			el.classList.toggle("is-active", active);
			el.setAttribute("aria-selected", String(active));
		});
		this.#activeSearchIndex = index;

		if (scrollIntoView && items[index]) {
			items[index].scrollIntoView({ block: "nearest" });
		}
	}

	#selectSearchIndex(index) {
		const emoji = this.#searchResults[index];
		if (!emoji) {
			this.closeSearch();
			return;
		}

		const match = getEmojiQueryAtCaret(this.#elements.chatInput) ?? this.#currentMatch;
		if (insertEmojiIntoInput(this.#elements.chatInput, emoji.name, emoji.url, match)) {
			this.#registry.recordEmojiUse(emoji.name);
		}
		this.closeSearch();
	}

	destroy() {
		this.#unsubscribeLang?.();
		this.#unsubscribeLang = null;
	}
}
