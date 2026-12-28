import { t, onLanguageChange } from "./i18n.js";
import { SPRITE_GUIDES, GUIDE_IMAGE_PATH } from "./sprite-guide-content.js";
import { MOCKS, animation } from "./sprite-guide-mocks.js";
import { createSendIcon } from "./sprite-share.js";

/**
 * The "?" guide of the sprite window: it explains the tab that is open. It takes the
 * place of the tab's content below the tab buttons; picking another tab closes it (the
 * other tab has its own guide, behind the same button).
 *
 * The guide is built when it opens, so its few pictures are only downloaded then, and it
 * is removed when it closes.
 */
export class SpriteGuide {
	#button;
	#panel;
	#dialog;
	#getCategory;
	#category = null;

	/**
	 * @param {{button: HTMLButtonElement, panel: HTMLElement, dialog: HTMLElement}} elements
	 * @param {() => string} getCategory - The tab that is open ("all", "favorites", ...)
	 */
	constructor({ button, panel, dialog }, getCategory) {
		this.#button = button;
		this.#panel = panel;
		this.#dialog = dialog;
		this.#getCategory = getCategory;
		button.addEventListener("click", () => {
			if (this.isOpen) this.close();
			else this.open(this.#getCategory());
		});
		onLanguageChange(() => {
			if (this.isOpen) this.#render();
		});
	}

	get isOpen() {
		return this.#category !== null;
	}

	open(category) {
		if (!SPRITE_GUIDES[category]) return;
		this.#category = category;
		this.#render();
		this.#panel.hidden = false;
		this.#dialog.classList.add("is-guide-open");
		this.#button.setAttribute("aria-expanded", "true");
		this.#dialog.scrollTop = 0;
	}

	close() {
		if (!this.isOpen) return;
		this.#category = null;
		this.#panel.hidden = true;
		this.#panel.replaceChildren();
		this.#dialog.classList.remove("is-guide-open");
		this.#button.setAttribute("aria-expanded", "false");
	}

	#render() {
		const guide = SPRITE_GUIDES[this.#category];
		const head = el("div", "sprite-guide-head");
		head.append(el("span", "sprite-guide-tab", t(guide.tab)));
		const close = el("button", "sprite-guide-close", "×");
		close.type = "button";
		close.setAttribute("aria-label", t("guide.close"));
		close.addEventListener("click", () => this.close());
		head.append(close);

		const title = el("h3", "sprite-guide-title", t(guide.title));
		const tagline = el("p", "sprite-guide-tagline", t(guide.tagline));
		this.#panel.replaceChildren(head, title, tagline, ...guide.blocks.map(renderBlock));
	}
}

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

/** Text nodes for a guide text: **bold**, `code` and {q} (the round "?"). */
export function formatText(text) {
	const nodes = [];
	const pattern = /\*\*(.+?)\*\*|`(.+?)`|\{q\}/g;
	let last = 0;
	for (const match of text.matchAll(pattern)) {
		if (match.index > last) nodes.push(document.createTextNode(text.slice(last, match.index)));
		if (match[1] !== undefined) nodes.push(el("b", null, match[1]));
		else if (match[2] !== undefined) nodes.push(el("kbd", null, match[2]));
		else nodes.push(el("span", "sprite-guide-q", "?"));
		last = match.index + match[0].length;
	}
	if (last < text.length) nodes.push(document.createTextNode(text.slice(last)));
	return nodes;
}

function paragraph(className, key) {
	const p = el("p", className);
	p.append(...formatText(t(key)));
	return p;
}

/** A drawing of MOCKS, only to look at: hidden from screen readers (the steps say it all). */
function drawing(name, className) {
	const box = el("div", className);
	box.setAttribute("aria-hidden", "true");
	box.inert = true;
	box.append(MOCKS[name]());
	return box;
}

function renderSteps(keys, plain = false) {
	const list = el("ol", "sprite-guide-steps");
	keys.forEach((key, index) => {
		const item = el("li");
		const number = el("span", plain ? "sprite-guide-num is-plain" : "sprite-guide-num");
		if (plain) number.append(createSendIcon());
		else number.textContent = String(index + 1);
		const text = el("div");
		text.append(...formatText(t(key)));
		item.append(number, text);
		list.append(item);
	});
	return list;
}

function renderBlock(block) {
	if (block.mock) return drawing(block.mock, "sprite-guide-mock");
	if (block.steps) return renderSteps(block.steps, block.plain);
	if (block.sub) return el("h4", "sprite-guide-sub", t(block.sub));
	if (block.tip) {
		const tip = paragraph(block.careful ? "sprite-guide-tip is-careful" : "sprite-guide-tip", block.tip);
		tip.prepend(el("b", "sprite-guide-tip-label", t(block.careful ? "guide.carefulLabel" : "guide.tipLabel")));
		return tip;
	}
	if (block.example) {
		const box = el("div", "sprite-guide-example");
		const text = el("div");
		text.append(el("b", null, t(block.name)), el("br"), ...formatText(t(block.text)));
		box.append(animation(block.example, "sprite-guide-example-sprite"), text);
		return box;
	}
	if (block.beforeAfter) {
		const box = el("div", "sprite-guide-before-after");
		block.beforeAfter.forEach(([file, key], index) => {
			if (index > 0) box.append(el("span", "sprite-guide-arrow", "⇄"));
			const figure = el("figure");
			const img = el("img", "is-pixel");
			img.src = GUIDE_IMAGE_PATH + file;
			img.alt = "";
			img.decoding = "async";
			figure.append(img, el("figcaption", null, t(key)));
			box.append(figure);
		});
		return box;
	}
	if (block.directions) {
		const box = el("div", "sprite-guide-directions");
		for (const [key, label] of block.directions) {
			const figure = el("figure");
			figure.append(animation(key, "sprite-guide-direction-sprite"), el("figcaption", null, t(label)));
			box.append(figure);
		}
		return box;
	}
	if (block.cardRow) {
		const { mock, text, steps } = block.cardRow;
		const row = el("div", "sprite-guide-card-row");
		row.append(drawing(mock, "sprite-guide-card-drawing"));
		if (text) row.append(paragraph("sprite-guide-card-text", text));
		if (steps) {
			const list = renderSteps(steps);
			list.classList.add("is-quiet");
			row.append(list);
		}
		return row;
	}
	return document.createComment("unknown guide block");
}
