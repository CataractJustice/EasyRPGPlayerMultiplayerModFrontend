import { t } from "./i18n.js";
import { drawSpriteBlock } from "./charset-catalog.js";

// What a sprite looks like before its sheet is there: an empty frame of the usual size
const EMPTY_SPRITE = { width: 72, height: 128 };

/**
 * A whole character sheet, laid out like the file: the 8 sprites of the sheet, 4
 * across and 2 down, each with all of its frames (three steps of walking, facing
 * up, right, down and left). Every sprite is a button with its number on it;
 * clicking one selects it.
 */
export class SheetViewer {
	#root;
	#onSelect;
	#cells = [];
	#image = null;

	/**
	 * @param {HTMLElement} root - Where the sprites go.
	 * @param {{onSelect: (index: number) => void}} options
	 */
	constructor(root, { onSelect }) {
		this.#root = root;
		this.#onSelect = onSelect;
		root.classList.add("sheet-viewer");
		root.setAttribute("role", "group");

		for (let index = 0; index < 8; index++) {
			const cell = document.createElement("button");
			cell.type = "button";
			cell.className = "sheet-cell";
			cell.setAttribute("aria-label", t("overrides.sprite.label", { n: index }));

			const canvas = document.createElement("canvas");
			const badge = document.createElement("span");
			badge.className = "sheet-cell-index";
			badge.textContent = `#${index}`;
			cell.append(canvas, badge);
			cell.addEventListener("click", () => this.#onSelect(index));

			this.#empty(canvas);
			this.#cells.push({ cell, canvas });
			root.appendChild(cell);
		}
	}

	/** 1 shows the sprites as they are in the sheet, 2 twice as big. */
	setZoom(zoom) {
		this.#root.style.setProperty("--sheet-zoom", String(zoom));
	}

	/**
	 * @param {Object} state
	 * @param {HTMLCanvasElement|HTMLImageElement|null} state.image - The sheet, null while it is not there.
	 * @param {number} state.selected - The sprite (0-7) that is chosen, -1 for all of them, anything else for none.
	 * @param {Set<number>} [state.marked] - Sprites the game used for the player's character.
	 */
	update({ image, selected, marked = new Set() }) {
		if (image !== this.#image) {
			this.#image = image;
			this.#cells.forEach(({ canvas }, index) => {
				if (!image || !drawSpriteBlock(canvas, image, index)) this.#empty(canvas);
				else this.#size(canvas);
			});
		}

		// Nothing to look at yet (no sheet chosen, or it is still loading): quiet empty boxes
		this.#root.classList.toggle("no-sheet", !image);
		const all = selected === -1;
		this.#root.classList.toggle("all-selected", all);
		this.#cells.forEach(({ cell }, index) => {
			const chosen = all || index === selected;
			const seen = marked.has(index);
			cell.disabled = !image;
			cell.classList.toggle("selected", chosen);
			cell.classList.toggle("seen", seen);
			cell.setAttribute("aria-pressed", String(chosen));
			const label = t(seen ? "overrides.sprite.seen" : "overrides.sprite.label", { n: index });
			cell.setAttribute("aria-label", label);
			cell.title = label;
		});
	}

	#empty(canvas) {
		canvas.width = EMPTY_SPRITE.width;
		canvas.height = EMPTY_SPRITE.height;
		canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
		this.#size(canvas);
	}

	// The size on the page follows the size of the picture and the zoom (see the style)
	#size(canvas) {
		canvas.style.setProperty("--cw", String(canvas.width));
		canvas.style.setProperty("--ch", String(canvas.height));
	}
}
