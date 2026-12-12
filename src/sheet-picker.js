import { t } from "./i18n.js";
import { findSheet, foldSheetName, loadCharsetImage, drawSheetOverview } from "./charset-catalog.js";

/**
 * A list of the character sheets of the game, each with a picture, that opens
 * under a text field when it is clicked. It always opens with every sheet in it,
 * whatever the field holds; typing then narrows the list down. (The browser's own
 * suggestion list only shows what matches the text in the field, so once a sheet
 * is chosen it shows nothing else.)
 *
 * Choosing a sheet puts its name in the field and calls `onPick`.
 */

const CHUNK = 48;
const MAX_LOADS = 4;
const VIEW_KEY = "sheet-picker-view";
const MIN_WIDTH = 920;
const MARGIN = 8;

let openPicker = null;
let pickerCount = 0;

function savedCompact() {
	try {
		return localStorage.getItem(VIEW_KEY) === "compact";
	} catch {
		return false;
	}
}

export class SheetPicker {
	#input;
	#getCatalog;
	#getGameId;
	#onPick;
	#id = `sheet-picker-${++pickerCount}`;

	#popup = null;
	#count = null;
	#list = null;
	#viewButtons = {};

	#isOpen = false;
	#compact = savedCompact();
	#filter = "";
	// The sheet the field held when the list was opened: marked and scrolled to
	#current = null;
	#selectOnClick = false;

	#sorted = [];
	#sortedFor = null;
	#folded = new Map();
	#names = [];
	#rendered = 0;
	#active = -1;

	#observer = null;
	#queue = [];
	#loading = 0;
	#token = 0;

	#reposition = event => {
		if (event?.target instanceof Node && this.#popup?.contains(event.target)) return;
		this.#position();
	};

	/**
	 * @param {HTMLInputElement} input - The text field the list opens under.
	 * @param {Object} options
	 * @param {() => Object} options.getCatalog - The sheets: name to {filename, source}.
	 * @param {() => string} options.getGameId
	 * @param {(sheet: string) => void} options.onPick - Called with the name of the chosen sheet.
	 */
	constructor(input, { getCatalog, getGameId, onPick }) {
		this.#input = input;
		this.#getCatalog = getCatalog;
		this.#getGameId = getGameId;
		this.#onPick = onPick;

		// The browser's own list would show up on top of this one
		input.removeAttribute("list");
		input.setAttribute("role", "combobox");
		input.setAttribute("aria-autocomplete", "list");
		input.setAttribute("aria-expanded", "false");
		input.setAttribute("aria-controls", `${this.#id}-list`);

		input.addEventListener("focus", () => {
			this.#selectOnClick = true;
			setTimeout(() => {
				if (document.activeElement === input) input.select();
			}, 0);
		});
		input.addEventListener("click", () => {
			// Typing now replaces the name, which is what is wanted when choosing another sheet
			if (this.#selectOnClick) input.select();
			this.#selectOnClick = false;
			this.open();
		});
		input.addEventListener("input", () => {
			this.open();
			this.#filter = input.value;
			this.#active = -1;
			this.#renderList(true);
		});
		input.addEventListener("keydown", event => this.#onKeyDown(event));
		input.addEventListener("blur", () => this.close());
	}

	get isOpen() {
		return this.#isOpen;
	}

	/** Opens the list with every sheet in it. */
	open() {
		if (this.#isOpen) return;
		if (openPicker && openPicker !== this) openPicker.close();
		openPicker = this;
		this.#isOpen = true;
		this.#ensurePopup();

		this.#filter = "";
		this.#active = -1;
		this.#current = findSheet(this.#getCatalog(), this.#input.value.trim())?.sheet ?? null;

		this.#popup.hidden = false;
		this.#input.setAttribute("aria-expanded", "true");
		window.addEventListener("resize", this.#reposition);
		window.addEventListener("scroll", this.#reposition, true);

		this.#renderList(false);
		this.#position();
		this.#scrollToCurrent();
	}

	close() {
		if (!this.#isOpen) return;
		this.#isOpen = false;
		this.#token++;
		this.#queue.length = 0;
		this.#observer?.disconnect();
		this.#observer = null;
		this.#popup.hidden = true;
		// Nothing is kept of the pictures
		this.#list.replaceChildren();
		this.#input.setAttribute("aria-expanded", "false");
		this.#input.removeAttribute("aria-activedescendant");
		window.removeEventListener("resize", this.#reposition);
		window.removeEventListener("scroll", this.#reposition, true);
		if (openPicker === this) openPicker = null;
	}

	/** Shows the sheets again, for when they were not all there when the list was opened. */
	refresh() {
		if (!this.#isOpen) return;
		this.#renderList(false);
		this.#position();
	}

	// ---------- choosing ----------

	#pick(sheet) {
		this.#input.value = sheet;
		this.close();
		this.#onPick?.(sheet);
	}

	#onKeyDown(event) {
		if (event.isComposing) return;

		if (!this.#isOpen) {
			if (event.key === "ArrowDown") {
				event.preventDefault();
				this.open();
			} else if (event.key === "Enter") {
				// A name that was typed in full
				const found = findSheet(this.#getCatalog(), this.#input.value.trim());
				if (found) {
					event.preventDefault();
					this.#onPick?.(found.sheet);
				}
			}
			return;
		}

		switch (event.key) {
			case "ArrowDown":
				event.preventDefault();
				this.#move(1);
				break;
			case "ArrowUp":
				event.preventDefault();
				this.#move(-1);
				break;
			case "PageDown":
				event.preventDefault();
				this.#move(this.#columns() * 3);
				break;
			case "PageUp":
				event.preventDefault();
				this.#move(-this.#columns() * 3);
				break;
			case "Enter":
				event.preventDefault();
				this.#chooseFromKeyboard();
				break;
			case "Escape":
				// Closes the list, not the window it is in
				event.preventDefault();
				event.stopPropagation();
				this.close();
				break;
			case "Tab":
				this.close();
				break;
			default:
		}
	}

	#chooseFromKeyboard() {
		let sheet = null;
		if (this.#active >= 0 && this.#names[this.#active]) {
			sheet = this.#names[this.#active];
		} else if (this.#filter.trim() && this.#names.length === 1) {
			sheet = this.#names[0];
		} else {
			sheet = findSheet(this.#getCatalog(), this.#input.value.trim())?.sheet ?? null;
		}
		if (sheet) this.#pick(sheet);
	}

	#move(delta) {
		const count = this.#names.length;
		if (count === 0) return;
		const next = this.#active < 0
			? (delta > 0 ? 0 : count - 1)
			: Math.min(count - 1, Math.max(0, this.#active + delta));
		this.#setActive(next);
	}

	#setActive(index) {
		this.#list.querySelector(".sheet-card.active")?.classList.remove("active");
		this.#active = index;
		if (index < 0) {
			this.#input.removeAttribute("aria-activedescendant");
			return;
		}
		while (index >= this.#rendered && this.#rendered < this.#names.length) this.#renderChunk();
		const card = this.#list.children[index];
		if (!card) return;
		card.classList.add("active");
		this.#input.setAttribute("aria-activedescendant", card.id);

		const top = card.offsetTop;
		const bottom = top + card.offsetHeight;
		if (top < this.#list.scrollTop) this.#list.scrollTop = Math.max(0, top - 8);
		else if (bottom > this.#list.scrollTop + this.#list.clientHeight) {
			this.#list.scrollTop = bottom - this.#list.clientHeight + 8;
		}
	}

	#columns() {
		const tracks = getComputedStyle(this.#list).gridTemplateColumns;
		return Math.max(1, tracks.split(" ").filter(Boolean).length);
	}

	// ---------- the window ----------

	#ensurePopup() {
		if (this.#popup) return;

		const popup = document.createElement("div");
		popup.className = "sheet-popup";
		popup.hidden = true;
		// Clicking in the list must not take the keyboard away from the field
		popup.addEventListener("mousedown", event => event.preventDefault());

		const head = document.createElement("div");
		head.className = "sheet-popup-head";
		this.#count = document.createElement("span");
		this.#count.className = "sheet-popup-count";

		const views = document.createElement("span");
		views.className = "sheet-popup-views";
		for (const [name, key] of [["full", "sheets.view.full"], ["compact", "sheets.view.compact"]]) {
			const button = document.createElement("button");
			button.type = "button";
			button.textContent = t(key);
			button.addEventListener("click", () => this.#setView(name === "compact"));
			this.#viewButtons[name] = button;
			views.appendChild(button);
		}
		head.append(this.#count, views);

		this.#list = document.createElement("div");
		this.#list.id = `${this.#id}-list`;
		this.#list.className = "sheet-popup-list";
		this.#list.setAttribute("role", "listbox");
		this.#list.addEventListener("click", event => {
			const card = event.target.closest?.(".sheet-card");
			if (card) this.#pick(card.dataset.sheet);
		});
		this.#list.addEventListener("scroll", () => this.#onScroll());

		popup.append(head, this.#list);
		document.body.appendChild(popup);
		this.#popup = popup;
	}

	#setView(compact) {
		this.#compact = compact;
		try {
			localStorage.setItem(VIEW_KEY, compact ? "compact" : "full");
		} catch {
			// Not saved, it applies until the page is reloaded
		}
		this.#renderList(false);
		this.#scrollToCurrent();
	}

	#position() {
		if (!this.#isOpen) return;
		const rect = this.#input.getBoundingClientRect();
		const viewWidth = document.documentElement.clientWidth;
		const viewHeight = window.innerHeight;

		const width = Math.min(viewWidth - MARGIN * 2, Math.max(rect.width, MIN_WIDTH));
		const left = Math.min(Math.max(MARGIN, rect.left), viewWidth - width - MARGIN);
		const below = viewHeight - rect.bottom - MARGIN;
		const above = rect.top - MARGIN;
		const placeBelow = below >= 340 || below >= above;
		const room = placeBelow ? below : above;

		const style = this.#popup.style;
		style.left = `${left}px`;
		style.width = `${width}px`;
		style.maxHeight = `${Math.max(200, Math.min(room, viewHeight * 0.8)) - 4}px`;
		if (placeBelow) {
			style.top = `${rect.bottom + 4}px`;
			style.bottom = "auto";
		} else {
			style.top = "auto";
			style.bottom = `${viewHeight - rect.top + 4}px`;
		}
	}

	// ---------- the sheets ----------

	#sortedNames() {
		const catalog = this.#getCatalog();
		if (this.#sortedFor !== catalog) {
			this.#sorted = Object.keys(catalog).sort();
			this.#sortedFor = catalog;
			this.#folded = new Map(this.#sorted.map(name => [name, foldSheetName(name)]));
		}
		return this.#sorted;
	}

	#renderList(resetScroll) {
		const all = this.#sortedNames();
		const tokens = foldSheetName(this.#filter.trim()).split(/\s+/).filter(Boolean);
		this.#names = tokens.length === 0
			? all
			: all.filter(name => {
				const folded = this.#folded.get(name);
				return tokens.every(token => folded.includes(token));
			});

		// Pictures still being fetched for the old cards are not wanted any more
		this.#token++;
		this.#queue.length = 0;
		this.#observer?.disconnect();
		this.#observer = new IntersectionObserver(entries => this.#onVisible(entries), {
			root: this.#list,
			rootMargin: "300px 0px"
		});

		this.#list.replaceChildren();
		this.#list.classList.toggle("compact", this.#compact);
		this.#rendered = 0;
		this.#updateHead();

		if (this.#names.length === 0) {
			const message = document.createElement("p");
			message.className = "sheet-popup-message";
			message.textContent = t(all.length === 0 ? "sheets.loading" : "sheets.none");
			this.#list.appendChild(message);
			return;
		}

		// Enough cards to reach the current sheet, if it is in the list
		const currentAt = this.#current ? this.#names.indexOf(this.#current) : -1;
		const wanted = Math.max(CHUNK, currentAt >= 0 ? currentAt + CHUNK / 2 : 0);
		while (this.#rendered < Math.min(wanted, this.#names.length)) this.#renderChunk();
		if (resetScroll) this.#list.scrollTop = 0;
	}

	#updateHead() {
		this.#count.textContent = t("sheets.count", { count: this.#names.length });
		for (const [name, button] of Object.entries(this.#viewButtons)) {
			const pressed = (name === "compact") === this.#compact;
			button.setAttribute("aria-pressed", String(pressed));
			button.classList.toggle("active", pressed);
		}
	}

	#renderChunk() {
		const end = Math.min(this.#rendered + CHUNK, this.#names.length);
		const fragment = document.createDocumentFragment();
		for (let position = this.#rendered; position < end; position++) {
			fragment.appendChild(this.#makeCard(this.#names[position], position));
		}
		this.#list.appendChild(fragment);
		this.#rendered = end;
	}

	#onScroll() {
		const list = this.#list;
		while (this.#rendered < this.#names.length && list.scrollTop + list.clientHeight > list.scrollHeight - 800) {
			this.#renderChunk();
		}
	}

	#scrollToCurrent() {
		const card = this.#list.querySelector(".sheet-card.current");
		if (!card) return;
		this.#list.scrollTop = Math.max(0, card.offsetTop - (this.#list.clientHeight - card.offsetHeight) / 2);
	}

	#makeCard(name, position) {
		const entry = this.#getCatalog()[name];
		const card = document.createElement("button");
		card.type = "button";
		card.className = "sheet-card";
		card.id = `${this.#id}-card-${position}`;
		card.setAttribute("role", "option");
		card.tabIndex = -1;
		card.dataset.sheet = name;
		card.title = name;
		if (name === this.#current) {
			card.classList.add("current");
			card.setAttribute("aria-selected", "true");
		}
		if (position === this.#active) card.classList.add("active");

		const art = document.createElement("span");
		art.className = "sheet-card-art";
		art.appendChild(document.createElement("canvas"));

		const label = document.createElement("span");
		label.className = "sheet-card-name";
		label.textContent = name;
		card.append(art, label);

		if (entry?.source === "custom") {
			const tag = document.createElement("span");
			tag.className = "sheet-card-tag";
			tag.textContent = t("sheets.custom");
			card.appendChild(tag);
		}

		this.#observer.observe(card);
		return card;
	}

	// ---------- the pictures ----------

	// Pictures are fetched when a card comes into view, a few at a time
	#onVisible(entries) {
		for (const entry of entries) {
			if (!entry.isIntersecting) continue;
			this.#observer.unobserve(entry.target);
			this.#queue.push(entry.target);
		}
		this.#pump();
	}

	#pump() {
		const token = this.#token;
		while (this.#loading < MAX_LOADS && this.#queue.length > 0) {
			const card = this.#queue.shift();
			if (!card.isConnected) continue;
			this.#loading++;
			this.#draw(card, token).finally(() => {
				this.#loading--;
				this.#pump();
			});
		}
	}

	async #draw(card, token) {
		const entry = this.#getCatalog()[card.dataset.sheet];
		if (!entry) return;
		try {
			const image = await loadCharsetImage(this.#getGameId(), entry.filename, { cache: false });
			if (token !== this.#token || !card.isConnected) return;
			drawSheetOverview(card.querySelector("canvas"), image, this.#compact);
			card.classList.add("ready");
		} catch {
			if (token === this.#token) card.classList.add("failed");
		}
	}
}
