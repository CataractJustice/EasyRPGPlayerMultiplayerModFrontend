import { t } from "./i18n.js";
import { loadCharsetCatalog, loadCharsetImage, drawSpriteThumb, drawFrameThumb, findSheet, foldSheetName } from "./charset-catalog.js";
import { sameFrames, previewFrame, framesSpec, DIRECTIONAL_FRAMES } from "./frame-sets.js";
import { SheetPicker } from "./sheet-picker.js";
import { SheetViewer } from "./sheet-viewer.js";
import { MAX_ID_LENGTH, isCleanText } from "./account-sync.js";
import { createShareButton } from "./sprite-share.js";

/**
 * Sprite overrides: rules that swap a sprite the game gives your character for
 * one of your own, e.g. "sheet abc #3 -> custom #0" for a sitting pose. A rule
 * names one sprite of a sheet (0-7) or the whole sheet (-1); the replacement can
 * keep the same number (-1) or name one.
 *
 * The rules are saved in this browser and in the player's account (see
 * account-sync.js). The game does the swap when it sets your
 * character's graphic, so other players see the replacement too (see
 * `setOwnSpriteOverrides` in the engine, src/multiplayer/spriteoverrides.h).
 *
 * The window also lists the sprites the game has given your character so far, so
 * you can see which sheets and numbers it uses (`getOwnGameSprites` in the engine).
 */

const MAX_RULES = 100;
// Packs group overrides so they can be turned on and off together (each one still has its own switch)
const MAX_PACKS = 20;
const MAX_PACK_NAME = 40;
const MAX_SHEET_NAME = 128;
// An override can show a saved frame set (custom frames) in place of a sprite: a copy of its
// frames is kept in the rule ("toFrames", and its name in "toName")
const MAX_FRAMES = 16;
const MAX_FRAME_SET_NAME = 40;
// The list of sprites the game used keeps only the latest ones: a new sprite pushes the oldest out
const MAX_SEEN = 2;
// What a side of the editor has chosen, besides one sprite (0-7): all of them, or nothing yet
const ALL = -1;
const NONE = -2;
const THUMB_BOX = { width: 48, height: 64 };
const SEEN_BOX = { width: 24, height: 32 };

function validIndex(value) {
	return Number.isInteger(value) && value >= -1 && value <= 7;
}

function validFrames(frames) {
	return Array.isArray(frames) && frames.length > 0 && frames.length <= MAX_FRAMES &&
		frames.every(f => f && Number.isInteger(f.col) && Number.isInteger(f.row) &&
			f.col >= 0 && f.col < 12 && f.row >= 0 && f.row < 8);
}

function validRule(rule) {
	return rule && isCleanText(rule.id, MAX_ID_LENGTH) &&
		isCleanText(rule.fromSheet, MAX_SHEET_NAME) && isCleanText(rule.toSheet, MAX_SHEET_NAME) &&
		validIndex(rule.fromIndex) && validIndex(rule.toIndex) &&
		(rule.toFrames === undefined || validFrames(rule.toFrames));
}

/** The frames part of a rule (to a frame set), to copy into another rule; {} for a sprite. */
function framesOf(rule) {
	if (!validFrames(rule?.toFrames)) return {};
	const name = typeof rule.toName === "string" && isCleanText(rule.toName, MAX_FRAME_SET_NAME) ? rule.toName : "";
	// A multi-directional set: 12 frames, shown by the way the character faces
	const directional = rule.toDirectional === true && rule.toFrames.length === DIRECTIONAL_FRAMES;
	return {
		toFrames: rule.toFrames.map(f => ({ col: f.col, row: f.row })),
		toName: name,
		...(directional ? { toDirectional: true } : {})
	};
}

/** The usable rules of a saved list (from this browser or from the account), in the form they are kept in. */
function cleanRules(saved) {
	if (!Array.isArray(saved)) return [];
	const ids = new Set();
	const rules = [];
	for (const rule of saved) {
		if (rules.length >= MAX_RULES) break;
		if (rule?.type === "pack" || !validRule(rule) || ids.has(rule.id)) continue;
		ids.add(rule.id);
		const clean = {
			id: rule.id,
			enabled: rule.enabled !== false,
			fromSheet: rule.fromSheet,
			fromIndex: rule.fromIndex,
			toSheet: rule.toSheet,
			toIndex: rule.toIndex,
			...framesOf(rule)
		};
		if (isCleanText(rule.pack, MAX_ID_LENGTH)) clean.pack = rule.pack;
		rules.push(clean);
	}
	return rules;
}

/** The packs of a saved list. They are kept in the same list as the rules, marked type "pack". */
function cleanPacks(saved) {
	if (!Array.isArray(saved)) return [];
	const ids = new Set();
	const packs = [];
	for (const pack of saved) {
		if (packs.length >= MAX_PACKS) break;
		if (pack?.type !== "pack" || !isCleanText(pack.id, MAX_ID_LENGTH) || ids.has(pack.id)) continue;
		if (!isCleanText(pack.name, MAX_PACK_NAME)) continue;
		ids.add(pack.id);
		packs.push({ id: pack.id, type: "pack", name: pack.name, enabled: pack.enabled !== false });
	}
	return packs;
}

/** Packs and rules of a saved list; a rule of a pack that is not there any more is left without one. */
function splitItems(saved) {
	const packs = cleanPacks(saved);
	const packIds = new Set(packs.map(pack => pack.id));
	const rules = cleanRules(saved);
	for (const rule of rules) {
		if (rule.pack && !packIds.has(rule.pack)) delete rule.pack;
	}
	return { packs, rules };
}

/** Whether a rule changes the game: its own switch, and its pack's if it is in one. */
function isActive(rule, packs) {
	if (!rule.enabled) return false;
	if (!rule.pack) return true;
	return packs.find(pack => pack.id === rule.pack)?.enabled !== false;
}

// A rule replaces one sprite of one sheet (sheet names are matched without regard to case)
function replacedSprite(rule) {
	return `${foldSheetName(rule.fromSheet)}\t${rule.fromIndex}`;
}

/**
 * Joins two lists of rules: the rules of the first, then the ones only the second has. A rule
 * that both have (the same id, or the same replaced sprite) is the first list's.
 */
export function mergeRules(preferred, other) {
	const rules = cleanRules(preferred);
	const ids = new Set(rules.map(rule => rule.id));
	const sprites = new Set(rules.map(replacedSprite));
	for (const rule of cleanRules(other)) {
		if (rules.length >= MAX_RULES) break;
		if (ids.has(rule.id) || sprites.has(replacedSprite(rule))) continue;
		ids.add(rule.id);
		sprites.add(replacedSprite(rule));
		rules.push(rule);
	}
	// Packs the same way: the first list's, then the ones only the second has
	const packs = cleanPacks(preferred);
	const packIds = new Set(packs.map(pack => pack.id));
	for (const pack of cleanPacks(other)) {
		if (packs.length >= MAX_PACKS) break;
		if (packIds.has(pack.id)) continue;
		packIds.add(pack.id);
		packs.push(pack);
	}
	const merged = splitItems([...packs, ...rules]);
	return [...merged.packs, ...merged.rules];
}

/** What is sent to the chat of an override: the sprites, not its place in this list. */
function sharedRule(rule) {
	return { fromSheet: rule.fromSheet, fromIndex: rule.fromIndex, toSheet: rule.toSheet, toIndex: rule.toIndex, ...framesOf(rule) };
}

function newId(prefix = "") {
	return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function validSprite(sprite) {
	return sprite && typeof sprite.sheet === "string" && sprite.sheet.length > 0 && sprite.sheet.length <= MAX_SHEET_NAME &&
		Number.isInteger(sprite.index) && sprite.index >= 0 && sprite.index <= 7;
}

function spriteKey(sprite) {
	return `${foldSheetName(sprite.sheet)}\t${sprite.index}`;
}

/** One rule per line, fields split by tabs, as the engine reads it. */
export function rulesToSpec(rules, packs = []) {
	return rules
		.filter(rule => isActive(rule, packs) && !/[\t\n\r]/.test(rule.fromSheet + rule.toSheet))
		.map(rule => (rule.toFrames
			// A fifth field: the frames of the frame set it shows
			? `${rule.fromSheet}\t${rule.fromIndex}\t${rule.toSheet}\t-1\t${framesSpec(rule.toFrames, rule.toDirectional)}`
			: `${rule.fromSheet}\t${rule.fromIndex}\t${rule.toSheet}\t${rule.toIndex}`))
		.join("\n");
}

export class SpriteOverridesController {
	#elements;
	#getPlayerFrame;

	#gameId = null;
	#indexPromise = null;
	#catalog = {};
	#catalogPromise = null;
	#catalogLoaded = false;

	#rules = [];
	#packs = [];
	#frameSets = null;
	#frameSetsRenderId = 0;
	// The pack whose name is being typed (just made, or ✎ pressed)
	#renamingPack = null;
	// The rule being made or changed; null while the list is shown
	#draft = null;
	#renderId = 0;

	// Sprites the game gave your character, newest first: [{sheet, index}]
	#seen = [];
	#seenKey = "";
	#seenRenderId = 0;

	#fromViewer;
	#toViewer;
	#pickers;
	// What each side of the editor shows: the sheet it was last loaded for and its image
	#views = {
		from: { key: null, catalogReady: false, image: null, token: 0 },
		to: { key: null, catalogReady: false, image: null, token: 0 }
	};

	/**
	 * @param {Object} elements - DOM element references.
	 * @param {Function} getPlayerFrame - Returns the player iframe element.
	 */
	constructor(elements, getPlayerFrame) {
		this.#elements = elements;
		this.#getPlayerFrame = getPlayerFrame;

		const e = elements;
		// Shown as a tab of the sprite picker: the picker closes it (and handles Escape)
		if (!e.embedded) {
			e.close.addEventListener("click", () => this.close());
			e.modal.addEventListener("click", event => {
				if (event.target === e.modal) this.close();
			});
			document.addEventListener("keydown", event => {
				if (event.key !== "Escape" || e.modal.hidden) return;
				if (this.#draft) this.#closeEditor();
				else this.close();
			});
		}

		e.add.addEventListener("click", () => this.#openEditor(null));
		e.addPack?.addEventListener("click", () => this.#addPack());
		e.cancel.addEventListener("click", () => this.#closeEditor());
		e.save.addEventListener("click", () => this.#saveDraft());
		e.fromCurrent.addEventListener("click", () => this.#useCurrentSprite());
		e.packSelect?.addEventListener("change", () => {
			if (this.#draft) this.#draft.pack = e.packSelect.value;
		});

		this.#fromViewer = new SheetViewer(e.fromViewer, { onSelect: index => this.#selectSprite("from", index) });
		this.#toViewer = new SheetViewer(e.toViewer, { onSelect: index => this.#selectSprite("to", index) });
		e.fromAll.addEventListener("click", () => this.#toggleAll("from"));
		e.toSame.addEventListener("click", () => this.#toggleAll("to"));
		e.toFrames?.addEventListener("click", () => this.#toggleFramesMode());

		const picker = side => new SheetPicker(side === "from" ? e.fromSheet : e.toSheet, {
			getCatalog: () => this.#catalog,
			getGameId: () => this.#gameId,
			onPick: sheet => this.#sheetChosen(side, sheet)
		});
		this.#pickers = { from: picker("from"), to: picker("to") };

		e.fromSheet.addEventListener("input", () => this.#sheetTyped("from"));
		e.toSheet.addEventListener("input", () => this.#sheetTyped("to"));
		e.fromPrev.addEventListener("click", () => this.#stepSheet("from", -1));
		e.fromNext.addEventListener("click", () => this.#stepSheet("from", 1));
		e.toPrev.addEventListener("click", () => this.#stepSheet("to", -1));
		e.toNext.addEventListener("click", () => this.#stepSheet("to", 1));

		e.zoom1.addEventListener("click", () => this.#setZoom(1));
		e.zoom2.addEventListener("click", () => this.#setZoom(2));
		e.seenClear.addEventListener("click", () => this.#clearSeen());
	}

	/**
	 * The saved frame sets (frame-sets.js FrameSetStore): an override can show one of them in
	 * place of a sprite ("Custom frames" in step 2 of the editor).
	 */
	setFrameSets(store) {
		this.#frameSets = store;
		store?.onChange(() => {
			if (this.#draft?.framesMode) this.#renderEditor();
		});
	}

	/** Called once the game is known: loads the saved rules. */
	attach(gameId, gameIndexPromise) {
		this.#gameId = gameId;
		this.#indexPromise = gameIndexPromise;
		this.#catalogPromise = null;
		this.#catalogLoaded = false;
		this.#key = `sprite-overrides:${gameId}`;
		this.#seenKey = `sprite-seen:${gameId}`;
		({ packs: this.#packs, rules: this.#rules } = this.#load());
		this.#seen = this.#loadSeen();
		this.#updateBadge();
	}

	#key = "";
	#channel = null;

	#load() {
		try {
			return splitItems(JSON.parse(localStorage.getItem(this.#key) || "[]"));
		} catch {
			return { packs: [], rules: [] };
		}
	}

	// Packs and rules in one list (that is how they are saved, here and in the account)
	#items() {
		return [...this.#packs.map(pack => ({ ...pack })), ...this.#rules.map(rule => ({ ...rule }))];
	}

	#persist() {
		try {
			localStorage.setItem(this.#key, JSON.stringify(this.#items()));
		} catch {
			// localStorage unavailable: the rules last until the page is reloaded
		}
	}

	/** Keeps the rules in the player's account too. `sync` is an AccountSpriteSync. */
	syncWith(sync) {
		this.#channel = sync.list("sprite-overrides", {
			read: () => this.#items(),
			replace: items => this.#adopt(items),
			merge: mergeRules
		});
	}

	// The rules the account has, in place of the ones of this browser (not a change to send back)
	#adopt(items) {
		({ packs: this.#packs, rules: this.#rules } = splitItems(items));
		this.#persist();
		// While the game is starting this is not possible yet: it gets the rules when it is ready
		this.applyToGame();
		this.#updateBadge();
		if (!this.#elements.modal.hidden) this.#renderList();
	}

	// ---------- the game ----------

	#api() {
		return this.#getPlayerFrame()?.contentWindow?.easyrpgPlayer;
	}

	/** Gives the rules to the game. Called when the game is ready and after every change. */
	applyToGame() {
		const api = this.#api();
		if (typeof api?.setOwnSpriteOverrides !== "function") return false;
		api.setOwnSpriteOverrides(rulesToSpec(this.#rules, this.#packs));
		return true;
	}

	#activeCount() {
		return this.#rules.filter(rule => isActive(rule, this.#packs)).length;
	}

	#updateBadge() {
		const badge = this.#elements.badge;
		if (!badge) return;
		const count = this.#activeCount();
		badge.textContent = String(count);
		badge.hidden = count === 0;
	}

	#changed() {
		this.#persist();
		this.#channel?.changed();
		const applied = this.applyToGame();
		this.#updateBadge();
		this.#renderList();
		const count = this.#activeCount();
		if (!applied && count > 0) {
			this.#setStatus(t("overrides.status.unsupported"), true);
		} else {
			this.#setStatus(count > 0 ? t("overrides.status.active", { count }) : t("overrides.status.none"));
		}
	}

	// ---------- the sprites the game used ----------

	#loadSeen() {
		try {
			const saved = JSON.parse(localStorage.getItem(this.#seenKey) || "[]");
			if (!Array.isArray(saved)) return [];
			return saved.filter(validSprite).slice(0, MAX_SEEN).map(sprite => ({ sheet: sprite.sheet, index: sprite.index }));
		} catch {
			return [];
		}
	}

	#persistSeen() {
		try {
			localStorage.setItem(this.#seenKey, JSON.stringify(this.#seen));
		} catch {
			// Kept until the page is reloaded
		}
	}

	/** Takes in what the game has given your character since the page was loaded. */
	#refreshSeen() {
		const raw = this.#api()?.getOwnGameSprites?.() ?? "";
		if (!raw) return;
		// The game lists them oldest first; the newest go first here
		const fresh = raw.split("\n")
			.map(line => {
				const [sheet, index] = line.split("\t");
				return { sheet, index: Number(index) };
			})
			.filter(validSprite)
			.reverse();
		const known = new Set(fresh.map(spriteKey));
		const older = this.#seen.filter(sprite => !known.has(spriteKey(sprite)));
		const merged = [...fresh, ...older].slice(0, MAX_SEEN);
		if (JSON.stringify(merged) !== JSON.stringify(this.#seen)) {
			this.#seen = merged;
			this.#persistSeen();
		}
	}

	#clearSeen() {
		this.#api()?.clearOwnGameSprites?.();
		this.#seen = [];
		this.#persistSeen();
		this.#renderSeen();
		if (this.#draft) this.#updateViewer("from");
	}

	/** The numbers of the sprites of a sheet that the game has used. */
	#seenIndexes(sheet) {
		const key = foldSheetName(sheet);
		return new Set(this.#seen.filter(sprite => foldSheetName(sprite.sheet) === key).map(sprite => sprite.index));
	}

	#renderSeen() {
		const { seen, seenList, seenHint, seenClear } = this.#elements;
		const supported = typeof this.#api()?.getOwnGameSprites === "function";
		seen.hidden = !supported && this.#seen.length === 0;
		seenList.replaceChildren();
		seenHint.hidden = this.#seen.length > 0;
		seenClear.hidden = this.#seen.length === 0;
		if (this.#seen.length === 0) return;

		// One row per sheet, with the numbers of it the game used
		const groups = new Map();
		for (const sprite of this.#seen) {
			const key = foldSheetName(sprite.sheet);
			if (!groups.has(key)) groups.set(key, { sheet: sprite.sheet, indexes: [] });
			groups.get(key).indexes.push(sprite.index);
		}

		const token = ++this.#seenRenderId;
		for (const group of groups.values()) {
			group.indexes.sort((a, b) => a - b);

			const row = document.createElement("div");
			row.className = "overrides-seen-group";
			const name = document.createElement("button");
			name.type = "button";
			name.className = "overrides-seen-sheet";
			name.textContent = group.sheet;
			name.title = t("overrides.seen.sheet", { sheet: group.sheet });
			name.addEventListener("click", () => this.#chooseSeen(group.sheet, -1));
			row.appendChild(name);

			const thumbs = [];
			for (const index of group.indexes) {
				const chip = document.createElement("button");
				chip.type = "button";
				chip.className = "overrides-seen-chip";
				chip.title = t("overrides.seen.sprite", { sheet: group.sheet, n: index });
				const canvas = document.createElement("canvas");
				canvas.width = SEEN_BOX.width;
				canvas.height = SEEN_BOX.height;
				const caption = document.createElement("span");
				caption.textContent = `#${index}`;
				chip.append(canvas, caption);
				chip.addEventListener("click", () => this.#chooseSeen(group.sheet, index));
				thumbs.push({ canvas, index });
				row.appendChild(chip);
			}
			seenList.appendChild(row);

			this.#imageFor(group.sheet).then(image => {
				if (!image || token !== this.#seenRenderId) return;
				for (const { canvas, index } of thumbs) drawSpriteThumb(canvas, image, index, SEEN_BOX);
			});
		}
	}

	#chooseSeen(sheet, index) {
		const d = this.#draft;
		if (!d) return;
		d.fromSheet = sheet;
		d.fromIndex = index;
		this.#elements.fromSheet.value = sheet;
		this.#renderEditor();
	}

	// ---------- window ----------

	async open() {
		this.#elements.modal.hidden = false;
		this.#closeEditor();
		this.#refreshSeen();
		this.#renderList();
		await this.#ensureCatalog();
		this.#renderList();
	}

	close() {
		this.#elements.modal.hidden = true;
		this.#pickers.from.close();
		this.#pickers.to.close();
		this.#draft = null;
		this.#renderId++;
	}

	#ensureCatalog() {
		if (!this.#catalogPromise) {
			this.#catalogPromise = loadCharsetCatalog(this.#indexPromise).then(catalog => {
				this.#catalog = catalog;
				this.#catalogLoaded = true;
				// The lists may have been opened before the sheets were there
				this.#pickers.from.refresh();
				this.#pickers.to.refresh();
			});
		}
		return this.#catalogPromise;
	}

	#setStatus(message, isError = false) {
		this.#elements.status.textContent = message;
		this.#elements.status.classList.toggle("error", isError);
	}

	async #imageFor(sheet) {
		// The game names sheets with the case its author used, the index is lowercase
		const found = findSheet(this.#catalog, sheet);
		if (!found) return null;
		try {
			return await loadCharsetImage(this.#gameId, found.filename);
		} catch {
			return null;
		}
	}

	// ---------- the list ----------

	#renderList() {
		const { list, empty } = this.#elements;
		const renderId = ++this.#renderId;
		list.replaceChildren();
		empty.hidden = this.#rules.length > 0 || this.#packs.length > 0;
		this.#elements.add.disabled = this.#rules.length >= MAX_RULES;
		if (this.#elements.addPack) this.#elements.addPack.disabled = this.#packs.length >= MAX_PACKS;

		// Overrides without a pack first, then each pack with its own
		for (const rule of this.#rules.filter(rule => !rule.pack)) {
			list.appendChild(this.#ruleRow(rule, renderId));
		}
		for (const pack of this.#packs) {
			list.appendChild(this.#packBlock(pack, renderId));
		}
	}

	#toggleSwitch(checked, label, onChange) {
		const toggle = document.createElement("label");
		toggle.className = "toggle-button overrides-toggle";
		toggle.title = label;
		const input = document.createElement("input");
		input.type = "checkbox";
		input.checked = checked;
		input.setAttribute("aria-label", label);
		input.addEventListener("change", () => onChange(input.checked));
		toggle.append(input, Object.assign(document.createElement("span"), { className: "toggle-switch" }));
		return toggle;
	}

	// A pack: its switch turns all of its overrides on or off at once; each keeps its own switch
	#packBlock(pack, renderId) {
		const block = document.createElement("li");
		block.className = "overrides-pack";
		block.classList.toggle("disabled", !pack.enabled);

		const head = document.createElement("div");
		head.className = "overrides-pack-head";
		const toggle = this.#toggleSwitch(pack.enabled, t("overrides.pack.toggle"), checked => {
			pack.enabled = checked;
			this.#changed();
		});

		const rules = this.#rules.filter(rule => rule.pack === pack.id);
		let name;
		if (this.#renamingPack === pack.id) {
			name = document.createElement("input");
			name.type = "text";
			name.className = "overrides-pack-name-input";
			name.maxLength = MAX_PACK_NAME;
			name.value = pack.name;
			name.setAttribute("aria-label", t("overrides.pack.name"));
			let done = false;
			const finish = keep => {
				if (done) return;
				done = true;
				const value = name.value.trim();
				this.#renamingPack = null;
				if (keep && value && isCleanText(value, MAX_PACK_NAME) && value !== pack.name) {
					pack.name = value;
					this.#changed();
				} else {
					this.#renderList();
				}
			};
			name.addEventListener("keydown", event => {
				if (event.key === "Enter") finish(true);
				if (event.key === "Escape") {
					event.stopPropagation();
					finish(false);
				}
			});
			name.addEventListener("blur", () => finish(true));
			queueMicrotask(() => {
				name.focus();
				name.select();
			});
		} else {
			name = document.createElement("span");
			name.className = "overrides-pack-name";
			name.textContent = pack.name;
			name.title = pack.name;
		}

		const count = document.createElement("span");
		count.className = "overrides-pack-count";
		count.textContent = t("overrides.pack.count", { count: rules.length });

		const buttons = document.createElement("span");
		buttons.className = "overrides-row-buttons";
		// The pack with its overrides, for the others to add to theirs (an empty one has nothing to send)
		const share = createShareButton("pack", () => ({
			name: pack.name,
			// Each keeps its own switch (an override that is off in the pack stays off)
			rules: this.#rules.filter(rule => rule.pack === pack.id)
				.map(rule => (rule.enabled ? sharedRule(rule) : { ...sharedRule(rule), enabled: false }))
		}));
		share.disabled = rules.length === 0;
		buttons.append(
			share,
			this.#iconButton("+", t("overrides.pack.add"), () => this.#openEditor(null, pack.id)),
			this.#iconButton("✎", t("overrides.pack.rename"), () => {
				this.#renamingPack = pack.id;
				this.#renderList();
			}),
			this.#iconButton("×", t("overrides.pack.remove"), () => {
				// Its overrides stay, just without a pack
				for (const rule of rules) delete rule.pack;
				this.#packs = this.#packs.filter(p => p !== pack);
				this.#changed();
			})
		);
		head.append(toggle, name, count, buttons);

		const inner = document.createElement("ul");
		inner.className = "overrides-list overrides-pack-list";
		for (const rule of rules) {
			inner.appendChild(this.#ruleRow(rule, renderId, pack));
		}
		if (rules.length === 0) {
			const hint = document.createElement("li");
			hint.className = "overrides-pack-empty";
			hint.textContent = t("overrides.pack.empty");
			inner.appendChild(hint);
		}
		block.append(head, inner);
		return block;
	}

	#addPack() {
		if (this.#packs.length >= MAX_PACKS) return;
		const pack = {
			id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
			type: "pack",
			name: t("overrides.pack.defaultName", { n: this.#packs.length + 1 }),
			enabled: true
		};
		this.#packs.push(pack);
		// Type its name straight away
		this.#renamingPack = pack.id;
		this.#changed();
	}

	#ruleRow(rule, renderId, pack = null) {
		const row = document.createElement("li");
		row.className = "overrides-row";
		// Greyed out while it is off, or while its pack is off (its own switch stays as it was)
		row.classList.toggle("disabled", !rule.enabled || (pack && !pack.enabled));

		const toggle = document.createElement("label");
		toggle.className = "toggle-button overrides-toggle";
		toggle.title = t("overrides.row.toggle");
		const input = document.createElement("input");
		input.type = "checkbox";
		input.checked = rule.enabled;
		input.setAttribute("aria-label", t("overrides.row.toggle"));
		input.addEventListener("change", () => {
			rule.enabled = input.checked;
			this.#changed();
		});
		toggle.append(input, Object.assign(document.createElement("span"), { className: "toggle-switch" }));

		const fallback = rule.fromIndex >= 0 ? rule.fromIndex : 0;
		const toIndex = rule.toIndex >= 0 ? rule.toIndex : fallback;
		const from = this.#spriteBlock(rule.fromSheet, rule.fromIndex >= 0 ? rule.fromIndex : 0,
			rule.fromIndex >= 0 ? `#${rule.fromIndex}` : t("overrides.all"), renderId);
		const to = rule.toFrames
			? this.#framesBlock(rule.toSheet, rule.toFrames, rule.toName, renderId, rule.toDirectional)
			: this.#spriteBlock(rule.toSheet, toIndex, rule.toIndex >= 0 ? `#${rule.toIndex}` : t("overrides.same"), renderId);

		const arrow = document.createElement("span");
		arrow.className = "overrides-arrow-inline";
		arrow.textContent = "→";
		arrow.setAttribute("aria-hidden", "true");

		const buttons = document.createElement("span");
		buttons.className = "overrides-row-buttons";
		buttons.append(
			createShareButton("override", () => sharedRule(rule)),
			this.#iconButton("✎", t("overrides.row.edit"), () => this.#openEditor(rule)),
			this.#iconButton("×", t("overrides.row.remove"), () => {
				this.#rules = this.#rules.filter(r => r !== rule);
				this.#changed();
			})
		);

		row.append(toggle, from, arrow, to, buttons);
		return row;
	}

	#iconButton(text, label, onClick) {
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = text;
		button.title = label;
		button.setAttribute("aria-label", label);
		button.addEventListener("click", onClick);
		return button;
	}

	// A picture of a sprite with its sheet name and number underneath
	#spriteBlock(sheet, previewIndex, detail, renderId, draw = true) {
		const block = document.createElement("span");
		block.className = "overrides-sprite";
		const canvas = document.createElement("canvas");
		canvas.className = "overrides-thumb";
		canvas.width = 24;
		canvas.height = 32;
		const name = document.createElement("span");
		name.className = "overrides-sprite-name";
		name.textContent = sheet;
		name.title = sheet;
		const info = document.createElement("span");
		info.className = "overrides-sprite-detail";
		info.textContent = detail;
		const text = document.createElement("span");
		text.className = "overrides-sprite-text";
		text.append(name, info);
		block.append(canvas, text);

		if (draw) {
			this.#imageFor(sheet).then(image => {
				if (renderId !== this.#renderId || !image) return;
				drawSpriteThumb(canvas, image, previewIndex, THUMB_BOX);
			});
		}
		return block;
	}

	// A frame set (custom frames) as the replacement: its first frame, its name and how many frames
	#framesBlock(sheet, frames, name, renderId, directional = false) {
		const detail = directional ? t("overrides.frames.directional") : t("overrides.frames.detail", { count: frames.length });
		const block = this.#spriteBlock(sheet, 0, detail, renderId, false);
		const label = block.querySelector(".overrides-sprite-name");
		label.textContent = name || sheet;
		label.title = name ? `${name} (${sheet})` : sheet;
		const canvas = block.querySelector("canvas");
		this.#imageFor(sheet).then(image => {
			if (renderId !== this.#renderId || !image) return;
			drawFrameThumb(canvas, image, previewFrame(frames, directional), THUMB_BOX);
		});
		return block;
	}

	// ---------- sent in the chat ----------

	/**
	 * Adds an override or a pack another player sent in the chat. A rule for a sprite that
	 * already has one takes its place (one rule per sprite, as in the editor).
	 * Resolves with "added", "exists" (nothing to change) or "full".
	 */
	/** Whether a shared override or pack is already the player's own (nothing would change). */
	hasShared(kind, item) {
		try {
			return this.addShared(kind, item, { dryRun: true }) === "exists";
		} catch {
			return false;
		}
	}

	addShared(kind, item, { dryRun = false } = {}) {
		const shared = (kind === "pack" ? item?.rules : [item]) ?? [];
		const rules = shared.filter(rule => validRule({ ...rule, id: "x" }));
		if (rules.length === 0 || rules.length !== shared.length) throw new Error("Not valid overrides");
		if (kind === "pack" && !isCleanText(item.name, MAX_PACK_NAME)) throw new Error("Not a valid pack");

		const sameSprite = (a, b) => foldSheetName(a.fromSheet) === foldSheetName(b.fromSheet) && a.fromIndex === b.fromIndex;
		const sameTarget = (a, b) => a.toSheet === b.toSheet && a.toIndex === b.toIndex &&
			!a.toFrames === !b.toFrames && (!a.toFrames || (sameFrames(a.toFrames, b.toFrames) && !!a.toDirectional === !!b.toDirectional));

		if (kind === "override") {
			const existing = this.#rules.find(rule => sameSprite(rule, item));
			if (existing && sameTarget(existing, item) && isActive(existing, this.#packs)) return "exists";
			if (dryRun) return "missing";
			if (existing) {
				delete existing.toFrames;
				delete existing.toName;
				delete existing.toDirectional;
				Object.assign(existing, sharedRule(item), { enabled: true });
				// On even when its pack is off: it leaves the pack
				if (existing.pack && !isActive(existing, this.#packs)) delete existing.pack;
			} else {
				if (this.#rules.length >= MAX_RULES) return "full";
				this.#rules.push({ id: newId(), enabled: true, ...sharedRule(item) });
			}
			this.#changed();
			return "added";
		}

		// A pack. One with the same name is the same pack: it gets these overrides (added again,
		// or after some of them were added one by one or by another pack, in any order)
		let pack = this.#packs.find(p => p.name === item.name) ?? null;
		const unique = [];
		for (const rule of rules) {
			if (!unique.some(other => sameSprite(other, rule))) unique.push(rule);
		}
		if (pack && pack.enabled && unique.every(shared => this.#rules.some(rule =>
			rule.pack === pack.id && rule.enabled === (shared.enabled !== false) && sameSprite(rule, shared) && sameTarget(rule, shared)))) {
			return "exists";
		}
		if (dryRun) return "missing";
		// A sprite has one rule: the pack's takes the place of one the player had for it
		const replaced = this.#rules.filter(rule => unique.some(shared => sameSprite(rule, shared)));
		if ((!pack && this.#packs.length >= MAX_PACKS) ||
			this.#rules.length - replaced.length + unique.length > MAX_RULES) return "full";

		if (pack) {
			pack.enabled = true;
		} else {
			pack = { id: newId("p"), type: "pack", name: item.name, enabled: true };
			this.#packs.push(pack);
		}
		this.#rules = this.#rules.filter(rule => !replaced.includes(rule));
		for (const rule of unique) {
			this.#rules.push({ id: newId(), enabled: rule.enabled !== false, ...sharedRule(rule), pack: pack.id });
		}
		this.#changed();
		return "added";
	}

	// ---------- the editor ----------

	#openEditor(rule, packId = null) {
		this.#draft = rule
			? {
				id: rule.id, fromSheet: rule.fromSheet, fromIndex: rule.fromIndex, toSheet: rule.toSheet, toIndex: rule.toIndex,
				pack: rule.pack ?? "",
				// Showing a frame set in place of a sprite (step 2 "Custom frames")
				framesMode: !!rule.toFrames, ...framesOf(rule)
			}
			// A new rule starts with the whole sheet, so the whole animation of a pose is replaced
			: { id: null, fromSheet: "", fromIndex: ALL, toSheet: "", toIndex: ALL, pack: packId ?? "", framesMode: false };
		const e = this.#elements;
		this.#fillPackSelect();
		e.view.hidden = true;
		e.editor.hidden = false;
		e.editorTitle.textContent = t(rule ? "overrides.editor.edit" : "overrides.editor.new");
		e.fromSheet.value = this.#draft.fromSheet;
		e.toSheet.value = this.#draft.toSheet;
		this.#setStatus("");
		this.#setZoom(this.#zoom);
		this.#refreshSeen();
		this.#renderSeen();
		this.#renderEditor();
		this.#ensureCatalog().then(() => {
			if (!this.#draft) return;
			this.#renderSeen();
			this.#renderEditor();
		});
		e.fromSheet.focus();
	}

	// "Pack": none, or one of the packs. Hidden while there are no packs.
	#fillPackSelect() {
		const select = this.#elements.packSelect;
		if (!select) return;
		select.replaceChildren(new Option(t("overrides.pack.none"), ""));
		for (const pack of this.#packs) {
			select.appendChild(new Option(pack.name, pack.id));
		}
		select.value = this.#draft?.pack ?? "";
		const wrap = select.closest(".overrides-pack-select");
		if (wrap) wrap.hidden = this.#packs.length === 0;
	}

	#closeEditor() {
		this.#pickers.from.close();
		this.#pickers.to.close();
		this.#draft = null;
		this.#elements.view.hidden = false;
		this.#elements.editor.hidden = true;
	}

	#zoom = 1;

	// 1: the sprites as they are in the sheet, side by side. 2: twice as big, one under the other.
	#setZoom(zoom) {
		this.#zoom = zoom;
		const e = this.#elements;
		e.editor.dataset.zoom = String(zoom);
		this.#fromViewer.setZoom(zoom);
		this.#toViewer.setZoom(zoom);
		for (const [button, value] of [[e.zoom1, 1], [e.zoom2, 2]]) {
			button.classList.toggle("active", zoom === value);
			button.setAttribute("aria-pressed", String(zoom === value));
		}
	}

	#sheetTyped(side) {
		if (!this.#draft) return;
		this.#leaveFramesMode(side);
		const input = side === "from" ? this.#elements.fromSheet : this.#elements.toSheet;
		this.#draft[side === "from" ? "fromSheet" : "toSheet"] = input.value.trim();
		this.#renderEditor();
	}

	#sheetChosen(side, sheet) {
		if (!this.#draft) return;
		this.#leaveFramesMode(side);
		this.#draft[side === "from" ? "fromSheet" : "toSheet"] = sheet;
		(side === "from" ? this.#elements.fromSheet : this.#elements.toSheet).value = sheet;
		this.#renderEditor();
	}

	/** Moves to the sheet before or after the one in the field, to look through them one by one. */
	async #stepSheet(side, delta) {
		await this.#ensureCatalog();
		if (!this.#draft) return;
		const names = Object.keys(this.#catalog).sort();
		if (names.length === 0) return;
		const current = findSheet(this.#catalog, side === "from" ? this.#draft.fromSheet : this.#draft.toSheet)?.sheet;
		const at = current ? names.indexOf(current) : -1;
		const next = at < 0
			? (delta > 0 ? 0 : names.length - 1)
			: (at + delta + names.length) % names.length;
		this.#sheetChosen(side, names[next]);
	}

	// A sprite (or a sheet, or "Same number") picked as the replacement: not a frame set any more
	#leaveFramesMode(side) {
		const d = this.#draft;
		if (side !== "to" || !d?.framesMode) return;
		d.framesMode = false;
		delete d.toFrames;
		delete d.toName;
		delete d.toDirectional;
	}

	#selectSprite(side, index) {
		if (!this.#draft) return;
		this.#leaveFramesMode(side);
		this.#draft[side === "from" ? "fromIndex" : "toIndex"] = index;
		this.#renderEditor();
	}

	/** "All sprites" / "Same number": pressed while it is on, it lets go, and no sprite is chosen until one is clicked. */
	#toggleAll(side) {
		if (!this.#draft) return;
		if (side === "to" && this.#draft.framesMode) {
			// From a frame set straight to "Same number"
			this.#leaveFramesMode(side);
			this.#draft.toIndex = ALL;
			this.#renderEditor();
			return;
		}
		const key = side === "from" ? "fromIndex" : "toIndex";
		this.#draft[key] = this.#draft[key] === ALL ? NONE : ALL;
		this.#renderEditor();
	}

	async #useCurrentSprite() {
		if (!this.#draft) return;
		const raw = this.#api()?.getOwnGameSprite?.() ?? "";
		const [sheet, index] = raw.split("\t");
		const number = Number(index);
		if (!sheet || !Number.isInteger(number) || number < 0 || number > 7) {
			this.#showEditorProblem(t("overrides.current.none"));
			return;
		}
		this.#refreshSeen();
		this.#renderSeen();
		// Just that sprite (All sprites, next to it, takes the whole sheet)
		this.#draft.fromSheet = sheet;
		this.#draft.fromIndex = number;
		this.#elements.fromSheet.value = sheet;
		this.#renderEditor();
	}

	/** "Custom frames": step 2 shows the saved frame sets in place of the sheets. Pressed again, back to sprites. */
	#toggleFramesMode() {
		const d = this.#draft;
		if (!d) return;
		d.framesMode = !d.framesMode;
		if (!d.framesMode) {
			// Back to a sprite: the sheet of the frame set stays, a sprite of it is to be picked
			delete d.toFrames;
			delete d.toName;
			delete d.toDirectional;
			d.toIndex = ALL;
			this.#elements.toSheet.value = d.toSheet;
		}
		this.#renderEditor();
	}

	#chooseFrameSet(set) {
		const d = this.#draft;
		if (!d) return;
		d.toSheet = set.sheet;
		d.toIndex = ALL;
		d.toFrames = set.frames.map(f => ({ col: f.col, row: f.row }));
		d.toName = set.name || "";
		if (set.directional) d.toDirectional = true;
		else delete d.toDirectional;
		this.#elements.toSheet.value = set.sheet;
		this.#renderEditor();
	}

	// The saved frame sets, to pick one as the replacement
	#renderFrameSets() {
		const d = this.#draft;
		const box = this.#elements.toFrameSets;
		if (!box || !d) return;
		const token = ++this.#frameSetsRenderId;
		box.replaceChildren();
		const sets = this.#frameSets?.list() ?? [];
		if (sets.length === 0) {
			const hint = document.createElement("p");
			hint.className = "overrides-framesets-empty";
			hint.textContent = t("overrides.frames.empty");
			box.appendChild(hint);
			return;
		}
		for (const set of sets) {
			const selected = !!d.toFrames && d.toSheet === set.sheet && sameFrames(d.toFrames, set.frames) &&
				!!d.toDirectional === !!set.directional;
			const card = document.createElement("button");
			card.type = "button";
			card.className = "overrides-frameset";
			card.classList.toggle("selected", selected);
			card.setAttribute("aria-pressed", String(selected));
			const name = set.name || t("frames.sets.defaultName", { sheet: set.sheet, count: set.frames.length });
			card.title = `${name} (${set.sheet})`;
			const canvas = document.createElement("canvas");
			canvas.width = THUMB_BOX.width;
			canvas.height = THUMB_BOX.height;
			const label = document.createElement("span");
			label.className = "overrides-frameset-name";
			label.textContent = name;
			const count = document.createElement("span");
			count.className = "overrides-frameset-count";
			count.textContent = set.directional ? t("overrides.frames.directional") : t("overrides.frames.detail", { count: set.frames.length });
			card.append(canvas, label, count);
			card.addEventListener("click", () => this.#chooseFrameSet(set));
			box.appendChild(card);
			this.#imageFor(set.sheet).then(image => {
				if (token !== this.#frameSetsRenderId || !image) return;
				drawFrameThumb(canvas, image, previewFrame(set.frames, set.directional), THUMB_BOX);
			});
		}
	}

	#validate() {
		const d = this.#draft;
		if (!d.fromSheet || d.fromIndex === NONE) return t("overrides.error.from");
		if (d.fromSheet.length > MAX_SHEET_NAME) return t("overrides.error.long");
		if (d.framesMode) {
			if (!d.toFrames) return t("overrides.error.toFrames");
			// The sheet of the frames must be one the game has
			return findSheet(this.#catalog, d.toSheet) ? null : t("overrides.error.to");
		}
		const target = findSheet(this.#catalog, d.toSheet);
		if (!target) return t("overrides.error.to");
		if (d.toIndex === NONE) return t("overrides.error.toSprite");
		if (foldSheetName(d.fromSheet) === foldSheetName(target.sheet) && (d.toIndex === ALL || d.toIndex === d.fromIndex)) {
			return t("overrides.error.same");
		}
		return null;
	}

	#renderEditor() {
		const d = this.#draft;
		if (!d) return;
		const e = this.#elements;
		this.#showView("from");
		this.#showView("to");
		this.#setPressed(e.fromAll, d.fromIndex === ALL);
		this.#setPressed(e.toSame, !d.framesMode && d.toIndex === ALL);
		// Custom frames: the saved frame sets show under the sprites (which stay, to pick a sprite instead)
		if (e.toFrames) {
			this.#setPressed(e.toFrames, !!d.framesMode);
			e.toFrameSets.hidden = !d.framesMode;
			if (d.framesMode) this.#renderFrameSets();
		}

		const problem = this.#validate();
		e.save.disabled = !!problem;
		e.summary.classList.toggle("error", !!problem && !!d.toSheet && !findSheet(this.#catalog, d.toSheet));
		if (problem) {
			e.summary.textContent = problem;
			return;
		}
		const from = d.fromIndex >= 0 ? `${d.fromSheet} #${d.fromIndex}` : t("overrides.summary.wholeSheet", { sheet: d.fromSheet });
		const to = d.framesMode
			? t("overrides.summary.frames", { name: d.toName || d.toSheet, count: d.toFrames.length })
			: d.toIndex >= 0 ? `${d.toSheet} #${d.toIndex}` : t("overrides.summary.sameNumber", { sheet: d.toSheet });
		e.summary.textContent = t("overrides.summary", { from, to });
	}

	#setPressed(button, pressed) {
		button.classList.toggle("selected", pressed);
		button.setAttribute("aria-pressed", String(pressed));
	}

	// The status line belongs to the list, which is hidden while the editor is open; a message
	// for something done in the editor goes to its summary line (the next change of the rule
	// writes the summary again).
	#showEditorProblem(message) {
		this.#elements.summary.textContent = message;
		this.#elements.summary.classList.add("error");
	}

	// The whole sheet of one side of the editor. Its image is fetched when the sheet changes
	// (or when the list of sheets arrives).
	#showView(side) {
		const d = this.#draft;
		const sheet = side === "from" ? d.fromSheet : d.toSheet;
		const view = this.#views[side];
		const key = foldSheetName(sheet);

		if (view.key !== key || view.catalogReady !== this.#catalogLoaded) {
			view.key = key;
			view.catalogReady = this.#catalogLoaded;
			view.image = null;
			const token = ++view.token;
			this.#imageFor(sheet).then(image => {
				if (view.token !== token) return;
				view.image = image;
				if (this.#draft) this.#updateViewer(side);
			});
		}
		this.#updateViewer(side);
	}

	#updateViewer(side) {
		const d = this.#draft;
		if (!d) return;
		const from = side === "from";
		(from ? this.#fromViewer : this.#toViewer).update({
			image: this.#views[side].image,
			selected: from ? d.fromIndex : (d.framesMode ? NONE : d.toIndex),
			marked: from ? this.#seenIndexes(d.fromSheet) : new Set()
		});
	}

	#saveDraft() {
		const d = this.#draft;
		if (!d || this.#validate()) return;
		// The replacement is saved with the name the catalog has for it
		d.toSheet = findSheet(this.#catalog, d.toSheet).sheet;
		const existing = d.id
			? this.#rules.find(rule => rule.id === d.id)
			// One rule per replaced sprite: a new one for the same sprite takes its place
			: this.#rules.find(rule =>
				foldSheetName(rule.fromSheet) === foldSheetName(d.fromSheet) && rule.fromIndex === d.fromIndex);

		const pack = this.#packs.some(p => p.id === d.pack) ? d.pack : "";
		// To a frame set: a copy of its frames (and name) is kept in the rule
		const frames = d.framesMode ? framesOf(d) : {};
		if (existing) {
			delete existing.toFrames;
			delete existing.toName;
			delete existing.toDirectional;
			Object.assign(existing, { fromSheet: d.fromSheet, fromIndex: d.fromIndex, toSheet: d.toSheet, toIndex: d.toIndex, enabled: true, ...frames });
			if (pack) existing.pack = pack;
			else delete existing.pack;
		} else {
			if (this.#rules.length >= MAX_RULES) {
				this.#showEditorProblem(t("overrides.error.full", { max: MAX_RULES }));
				return;
			}
			this.#rules.push({
				id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
				enabled: true,
				fromSheet: d.fromSheet,
				fromIndex: d.fromIndex,
				toSheet: d.toSheet,
				toIndex: d.toIndex,
				...frames,
				...(pack ? { pack } : {})
			});
		}
		this.#closeEditor();
		this.#changed();
	}
}
