import { t } from "./i18n.js";
import { GUIDE_IMAGE_PATH, GUIDE_SHEETS, GUIDE_ANIMATIONS } from "./sprite-guide-content.js";
import { createSendIcon } from "./sprite-share.js";

/**
 * The windows drawn in the "?" guides: small, still copies of the real ones, with the same
 * labels (so they are translated) and the page's colors (so they follow the theme). Nothing
 * in them can be clicked. Numbered marks point at what the steps below them explain.
 *
 * Sprites are cut out of the sheets of GUIDE_SHEETS, so a whole guide needs only a few
 * small pictures, downloaded once.
 */

const FRAME_W = 24;
const FRAME_H = 32;

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function div(className, ...children) {
	const node = el("div", className);
	node.append(...children);
	return node;
}

/** Puts mark `number` on a part of a drawing: on its top-left corner, or "tr", "b" (below) or "r" (right). */
function mark(node, number, place = "tl") {
	node.classList.add("sg-marked");
	node.append(el("span", `sprite-guide-dot is-${place}`, String(number)));
	return node;
}

/** A piece of a sheet: x, y, width and height in pixels of the sheet. The box scales it. */
export function crop(sheetKey, x, y, width, height, className = "") {
	const sheet = GUIDE_SHEETS[sheetKey];
	const box = el("div", `sg-crop ${className}`.trim());
	box.style.aspectRatio = `${width} / ${height}`;
	const img = el("img");
	img.src = GUIDE_IMAGE_PATH + sheet.file;
	img.alt = "";
	img.decoding = "async";
	img.draggable = false;
	img.style.width = `${(sheet.width / width) * 100}%`;
	img.style.left = `${(-x / width) * 100}%`;
	img.style.top = `${(-y / height) * 100}%`;
	box.append(img);
	return box;
}

const frame = (sheet, col, row, className) => crop(sheet, col * FRAME_W, row * FRAME_H, FRAME_W, FRAME_H, className);
/** Sprite k of a sheet, facing down and standing (the picture of the picker). */
const sprite = (sheet, k, className) => frame(sheet, (k % 4) * 3 + 1, Math.floor(k / 4) * 4 + 2, className);
/** All 12 frames of sprite k. */
const spriteBlock = (sheet, k, className) => crop(sheet, (k % 4) * 3 * FRAME_W, Math.floor(k / 4) * 4 * FRAME_H, 3 * FRAME_W, 4 * FRAME_H, className);

/** One frame box that plays an animation of GUIDE_ANIMATIONS (still, when the system asks for less motion). */
export function animation(key, className = "") {
	const { sheet, ms, frames } = GUIDE_ANIMATIONS[key];
	const box = frame(sheet, frames[0][0], frames[0][1], `sg-anim ${className}`.trim());
	const img = box.firstChild;
	const still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
	if (!still && typeof img.animate === "function") {
		// A frame box is one frame wide and high, so frame (col, row) is at -col, -row times 100%
		const keyframes = frames.map(([col, row], index) => ({ left: `${-col * 100}%`, top: `${-row * 100}%`, offset: index / frames.length, easing: "step-end" }));
		const [col, row] = frames.at(-1);
		keyframes.push({ left: `${-col * 100}%`, top: `${-row * 100}%`, offset: 1 });
		img.animate(keyframes, { duration: ms * frames.length, iterations: Infinity });
	}
	return box;
}

const btn = (text, className = "") => el("span", `sg-btn ${className}`.trim(), text);
const input = (text, className = "") => el("span", `sg-input ${className}`.trim(), text);
const row = (className, ...children) => div(`sg-row ${className}`.trim(), ...children);

function toggle(label, on, className = "") {
	const button = btn("", `sg-toggle ${className}`.trim());
	button.append(el("span", null, label), el("span", on ? "sg-switch is-on" : "sg-switch"));
	return button;
}

function sendButton() {
	const button = btn("", "sg-icon");
	button.append(createSendIcon());
	return button;
}

/** A card of the sprite grid. */
function card(picture, label, { selected = false, star = null, extra = null } = {}) {
	const box = div(selected ? "sg-card is-selected" : "sg-card");
	const inner = div("sg-card-inner", picture, el("span", null, label));
	if (extra) inner.append(el("small", null, extra));
	box.append(inner);
	if (star) box.append(el("span", star === "on" ? "sg-star is-on" : "sg-star", star === "on" ? "★" : "☆"));
	return box;
}

const heroCard = (k, options) => card(sprite("hero001", k, "sg-thumb"), t("sprite.label", { sheet: "主人公_001", index: k }), options);

function tabs(active) {
	const list = div("sg-tabs");
	for (const category of ["all", "favorites", "custom", "frames", "overrides"]) {
		list.append(el("span", category === active ? "sg-tab is-active" : "sg-tab", t(`sprite.category.${category}`)));
	}
	return list;
}

function pages(page, total) {
	return div("sg-pages", btn(t("sprite.prev"), page <= 1 ? "is-disabled" : ""), input(String(page), "sg-page"), el("span", "sg-page-total", t("sprite.pageTotal", { total }).trim()), btn(t("sprite.next"), page >= total ? "is-disabled" : ""));
}

/** The picker window: tabs, content and footer. */
function picker(active, ...children) {
	return div("sg-window", el("div", "sg-window-title", t("sprite.title")), tabs(active), ...children);
}

function pickerFooter(left, right) {
	const footer = row("sg-footer", ...left);
	if (right) footer.append(right);
	return footer;
}

/**
 * A part of a sheet on a checkerboard, as in the editors: columns col0.. and rows row0..
 * `picks` are the frames chosen on it: [col, row, label, className?].
 */
function sheetView(sheetKey, col0, row0, cols, rows, picks) {
	const view = div("sg-sheet");
	view.append(crop(sheetKey, col0 * FRAME_W, row0 * FRAME_H, cols * FRAME_W, rows * FRAME_H, "sg-sheet-crop"));
	const grid = div("sg-sheet-grid");
	grid.style.backgroundSize = `${100 / cols}% ${100 / rows}%`;
	view.append(grid);
	const cells = [];
	for (const [col, rowIndex, label, className] of picks) {
		const cell = el("span", `sg-pick ${className ?? ""}`.trim());
		cell.style.left = `${((col - col0) / cols) * 100}%`;
		cell.style.top = `${((rowIndex - row0) / rows) * 100}%`;
		cell.style.width = `${100 / cols}%`;
		cell.style.height = `${100 / rows}%`;
		cell.append(el("span", "sg-pick-label", label));
		view.append(cell);
		cells.push(cell);
	}
	return { view, cells };
}

/** The top of the Custom Frames editor: title, sheet name, Load and zoom. */
function editorTop(sheetName) {
	const name = input(sheetName, "sg-grow");
	const top = div("sg-editor-top", el("div", "sg-window-title", t("frames.title")), row("", el("span", "sg-label", t("frames.sheet")), name, btn(t("frames.load")), btn("−"), el("span", "sg-label", "1x"), btn("+")));
	return { top, name };
}

function editorBottom(on, setName, status) {
	const enable = toggle(t("frames.enable"), on);
	const save = btn(t("frames.sets.save"));
	const bottom = div("sg-editor-bottom", row("", enable, btn(t("frames.clear")), input(setName, "sg-name"), save, el("span", "sg-status", status)), el("p", "sg-note", t("frames.note")));
	return { bottom, enable, save };
}

function preview(picture) {
	return div("sg-preview", el("span", null, t("frames.preview")), picture);
}

export const MOCKS = {
	all() {
		const search = input("主人公_00", "sg-search");
		search.append(el("span", "sg-input-x", "×"));
		const grid = div("sg-grid");
		for (let k = 0; k < 7; k++) grid.append(heroCard(k, { selected: k === 0 }));
		mark(grid.firstChild, 1);
		mark(search, 2);
		const remove = mark(btn(t("sprite.remove")), 3);
		const animate = mark(toggle(t("sprite.animate"), false), 4);
		return picker("all", row("sg-search-row", search), grid, pickerFooter([remove, animate], mark(pages(1, 6), 5)));
	},

	favorites() {
		const grid = div("sg-grid");
		for (let k = 0; k < 4; k++) grid.append(heroCard(k, { star: "on" }));
		mark(grid.firstChild, 1);
		mark(grid.children[1].querySelector(".sg-star"), 2, "tr");
		return picker("favorites", grid, pickerFooter([btn(t("sprite.remove")), toggle(t("sprite.animate"), false)], pages(1, 1)));
	},

	frames() {
		const set = card(frame("event023", 3, 5, "sg-thumb"), t("guide.frames.tv.name"), { extra: t("frames.sets.count", { count: 4 }) });
		const add = card(el("span", "sg-plus", "+"), t("frames.sets.new"));
		add.classList.add("is-new");
		mark(add, 1);
		mark(set, 2);
		return picker("frames", div("sg-grid", set, add), pickerFooter([btn(t("sprite.remove")), toggle(t("sprite.animate"), false)]));
	},

	framesEditor() {
		const { top, name } = editorTop("イベント_023");
		mark(name, 1);
		// Madotsuki's TV is sprite #5 of イベント_023: columns 3-5, rows 4-7
		const { view, cells } = sheetView("event023", 0, 4, 6, 4, [[3, 5, "1"], [4, 5, "2"], [5, 5, "3"], [4, 7, "4", "is-last"]]);
		mark(cells[0], 2);
		const list = div("sg-frame-list");
		[[3, 5, 2, 1], [4, 5, 2, 2], [5, 5, 2, 3], [4, 7, 4, 2]].forEach(([col, rowIndex, sheetRow, step], index, all) => {
			const item = row(index === all.length - 1 ? "sg-frame-row is-selected" : "sg-frame-row", el("span", "sg-frame-num", String(index + 1)), frame("event023", col, rowIndex, "sg-mini"), el("span", "sg-grow", t("frames.label", { sprite: 6, row: sheetRow, frame: step })), btn("↑", index === 0 ? "is-disabled" : ""), btn("↓", index === all.length - 1 ? "is-disabled" : ""), btn("×"));
			list.append(item);
		});
		mark(list, 5);
		const side = div("sg-editor-side", mark(preview(frame("event023", 3, 5, "sg-preview-sprite")), 3), mark(toggle(t("frames.directional"), false, "sg-wide"), 4), list);
		const { bottom, enable, save } = editorBottom(false, t("guide.frames.tv.name"), t("frames.status.off"));
		mark(enable, 6);
		mark(save, 7);
		return div("sg-window", top, div("sg-editor-body", view, side), bottom);
	},

	dirEditor() {
		const { top } = editorTop("主人公_005");
		// 主人公_005: Witch (columns 0-2), Oni (3-5), Madotsuki (6-8), Traffic Light (9-11); rows up, right, down, left
		const picks = [];
		for (const [arrow, col, rowIndex] of [["↑", 0, 0], ["→", 3, 1], ["↓", 9, 2], ["←", 6, 3]]) {
			for (let step = 0; step < 3; step++) picks.push([col + step, rowIndex, `${arrow}${step + 1}`, arrow === "←" && step === 2 ? "is-last" : ""]);
		}
		const { view, cells } = sheetView("hero005", 0, 0, 12, 4, picks);
		mark(view, 4, "l");
		mark(cells.at(-1), 3, "b");
		const slots = div("sg-slots");
		let chosen = null;
		for (const [direction, arrow, col, rowIndex] of [["up", "↑", 0, 0], ["right", "→", 3, 1], ["down", "↓", 9, 2], ["left", "←", 6, 3]]) {
			slots.append(el("span", "sg-slot-label", `${arrow} ${t(`frames.directional.${direction}`)}`));
			for (let step = 0; step < 3; step++) {
				const slot = div("sg-slot", el("span", "sg-slot-num", String(step + 1)), el("span", "sg-slot-x", "×"), frame("hero005", col + step, rowIndex, "sg-slot-sprite"));
				if (direction === "left" && step === 2) {
					slot.classList.add("is-selected");
					chosen = slot;
				}
				slots.append(slot);
			}
		}
		mark(chosen, 2);
		const side = div("sg-editor-side", preview(frame("hero005", 7, 3, "sg-preview-sprite")), mark(toggle(t("frames.directional"), true, "sg-wide"), 1), slots, el("p", "sg-note", t("frames.directional.hint", { count: 12 })));
		const { bottom, enable } = editorBottom(true, t("guide.frames.dir.name"), t("frames.directional.on"));
		mark(enable, 5);
		return div("sg-window", top, div("sg-editor-body", view, side), bottom);
	},

	overridesEditor() {
		const seen = div("sg-seen", row("sg-seen-head", el("b", null, t("overrides.seen.title")), btn(t("overrides.seen.clear"))), row("", el("span", "sg-chip", "主人公_001"), div("sg-seen-sprite", sprite("hero001", 0, "sg-mini"), el("small", null, "#0"))));
		mark(seen, 1);
		const side = (title, sheetKey, sheetName, selected, buttons) => {
			const blocks = div("sg-blocks");
			for (let k = 0; k < 8; k++) {
				const block = div(k === selected ? "sg-block is-selected" : "sg-block", el("span", "sg-block-num", `#${k}`), spriteBlock(sheetKey, k));
				blocks.append(block);
			}
			return { box: div("sg-side", el("div", "sg-side-title", title), row("", btn("◀"), input(sheetName, "sg-grow"), btn("▶")), row("", ...buttons), blocks) };
		};
		const all = btn(t("overrides.all"));
		const same = btn(t("overrides.same"));
		const frames = btn(t("overrides.frames.button"));
		const from = side(t("overrides.from.title"), "hero001", "主人公_001", 0, [btn(t("overrides.current")), all]);
		const to = side(t("overrides.to.title"), "event025", "イベント_025", 4, [same, frames]);
		mark(from.box, 2);
		mark(all, 3, "tr");
		mark(to.box, 4);
		mark(same, 5, "tr");
		mark(frames, 6, "tr");
		const save = mark(btn(t("overrides.save"), "is-primary"), 7);
		const summary = el("p", "sg-summary", t("overrides.summary", { from: "主人公_001 #0", to: "イベント_025 #4" }));
		return div("sg-window", el("div", "sg-window-title", t("overrides.editor.new")), seen, div("sg-sides", from.box, el("span", "sg-sides-arrow", "→"), to.box), summary, row("sg-end", btn(t("overrides.cancel")), save));
	},

	overrides() {
		const name = (sheet, number) => div("sg-ov-name", el("span", null, sheet), el("small", null, number));
		const actions = row("sg-ov-actions", mark(sendButton(), 2, "b"), mark(btn("✎", "sg-icon"), 3, "b"), mark(btn("×", "sg-icon"), 4, "b"));
		const rule = row("sg-ov-row", mark(el("span", "sg-switch is-on"), 1), sprite("hero001", 0, "sg-mini"), name("主人公_001", "#0"), el("span", "sg-arrow", "→"), sprite("event025", 4, "sg-mini"), name("イベント_025", "#4"), actions);
		const footer = pickerFooter([mark(btn(t("overrides.add")), 5), mark(btn(t("overrides.pack.new")), 6)], el("span", "sg-status", t("overrides.status.active", { count: 1 })));
		return picker("overrides", el("p", "sg-help", t("overrides.help")), rule, footer);
	},

	/** A card with its star on, for "The star". */
	starCard() {
		return heroCard(1, { star: "on", selected: true });
	},

	/** Reimu's card, and her whole sheet next to it. */
	reimu() {
		const sheet = el("figure", "sg-reimu-sheet");
		sheet.append(spriteBlock("reimu", 0), el("figcaption", null, t("guide.custom.sheet")));
		return div("sg-pictures", card(sprite("reimu", 0, "sg-thumb"), "Custom4 #2", { selected: true }), sheet);
	},
};
