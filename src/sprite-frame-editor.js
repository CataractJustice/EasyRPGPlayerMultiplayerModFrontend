import { t } from "./i18n.js";
import { loadCharsetCatalog, loadCharsetImage, findSheet, foldSheetName } from "./charset-catalog.js";
import { SheetPicker } from "./sheet-picker.js";
import { sameSet, framesSpec, DIRECTIONAL_FRAMES } from "./frame-sets.js";

/**
 * Custom frames for the player's own character.
 *
 * For sheets that hold objects or odd animations, the usual "4 directions x 3
 * frames" layout does not fit. Here the player picks frames of a charset sheet,
 * one after the other, and puts them in order. The game then shows those frames
 * while walking (first frame when standing still) instead of the sprite of the
 * picker. With one frame the character is a still image.
 *
 * Frames are cells of the RPG Maker charset grid, like in the RPG Maker 2000/2003
 * editor: a sheet is 12 frames wide and 8 tall (4 x 2 sprites of 3 x 4 frames), so
 * the usual 288x256 sheet has 24x32 frames. There are no free rectangles and no
 * new images, only a choice of existing frames.
 *
 * Nothing is saved: the frames live in this page and in the running game, so a
 * reload goes back to the normal sprite.
 *
 * The game does the drawing and tells the other players (see
 * `setOwnCustomFrames` / `clearOwnCustomFrames` in the engine).
 */

// Same grid and limit as the engine (src/multiplayer/customframes.h)
export const GRID_COLUMNS = 12;
export const GRID_ROWS = 8;
export const MAX_FRAMES = 16;
// A sprite is 3 frames wide and 4 tall; a sheet holds 4 x 2 of them
const SPRITE_COLUMNS = 3;
const SPRITE_ROWS = 4;
const SPRITES_PER_ROW = 4;

// The sheet is shown big, since a frame is only 24x32 pixels. Two sizes: the
// normal one and double of it.
const ZOOM_NORMAL = 4;
const ZOOM_DOUBLE = 8;
// Ticks per frame at the default move speed is 8; the game runs at 60 ticks/s
const PREVIEW_FRAME_MS = 133;
const PREVIEW_BOX = 160;
const THUMB_BOX = 56;
const APPLY_DELAY_MS = 120;
// Multi-directional sets: a row per direction, in the order of a charset sprite's rows
const DIRECTIONS = ["up", "right", "down", "left"];
const DIRECTION_ARROWS = ["↑", "→", "↓", "←"];
const STEPS = 3;
// The preview walks (steps 2-3-2-1, like the game) and turns: down, left, up, right
const PREVIEW_WALK = [1, 2, 1, 0];
const PREVIEW_TURNS = [2, 3, 0, 1];
const PREVIEW_WALKS_PER_TURN = 3;

/** "col,row;col,row" as the engine reads it. */
export function framesToSpec(frames) {
	return frames.map(f => `${f.col},${f.row}`).join(";");
}

/**
 * Size of one frame of a sheet, or null when the sheet does not follow the
 * charset grid (the usual 288x256 gives 24x32).
 */
export function gridFor(sheetWidth, sheetHeight) {
	if (
		!Number.isInteger(sheetWidth) || !Number.isInteger(sheetHeight) ||
		sheetWidth <= 0 || sheetHeight <= 0 ||
		sheetWidth % GRID_COLUMNS !== 0 || sheetHeight % GRID_ROWS !== 0
	) {
		return null;
	}
	return { width: sheetWidth / GRID_COLUMNS, height: sheetHeight / GRID_ROWS };
}

/**
 * Frames between two frames of the grid (both included), left to right and top
 * to bottom, like reading a page.
 */
export function framesBetween(a, b) {
	const col1 = Math.min(a.col, b.col);
	const col2 = Math.max(a.col, b.col);
	const row1 = Math.min(a.row, b.row);
	const row2 = Math.max(a.row, b.row);
	const frames = [];
	for (let row = row1; row <= row2; row++) {
		for (let col = col1; col <= col2; col++) {
			frames.push({ col, row });
		}
	}
	return frames;
}

/** Where a frame is in the RPG Maker sprite layout (all numbers start at 1). */
export function describeFrame(frame) {
	const sprite = Math.floor(frame.row / SPRITE_ROWS) * SPRITES_PER_ROW + Math.floor(frame.col / SPRITE_COLUMNS);
	return {
		sprite: sprite + 1,
		row: (frame.row % SPRITE_ROWS) + 1,
		frame: (frame.col % SPRITE_COLUMNS) + 1
	};
}

export class SpriteFrameEditor {
	#elements;
	#getPlayerFrame;

	#gameId = null;
	#indexPromise = null;
	#catalogPromise = null;
	// Sheet name to its file ({filename, source}); the game's sheets and the custom charsets
	#charsets = {};
	#frameSets = null;
	#sheetPicker;

	#sheet = "";
	// Sprite slot (0-7) of the picker the sheet was opened from, shown on the sheet
	#origin = null;
	#image = null;
	// Size of one frame of the loaded sheet, null if it does not follow the grid
	#cell = null;
	#zoom = ZOOM_NORMAL;
	#frames = [];
	#selected = -1;
	#enabled = false;
	// Multi-directional set: 12 places (direction * 3 + step), each a frame or null. It is kept
	// apart from the normal list, so turning the switch off and on loses neither.
	#directional = false;
	#dirFrames = new Array(DIRECTIONAL_FRAMES).fill(null);
	// The place a frame clicked on the sheet goes to
	#dirSlot = 0;

	#drag = null;
	#hover = null;
	#applyTimer = null;
	#previewId = null;
	#previewStart = 0;
	#loadId = 0;

	/**
	 * @param {Object} elements - DOM element references.
	 * @param {Function} getPlayerFrame - Returns the player iframe element.
	 * @param {import("./frame-sets.js").FrameSetStore} [frameSets] - Where favorite sets are saved.
	 */
	constructor(elements, getPlayerFrame, frameSets = null) {
		this.#elements = elements;
		this.#getPlayerFrame = getPlayerFrame;
		this.#frameSets = frameSets;

		const e = elements;
		e.close.addEventListener("click", () => this.close());
		e.modal.addEventListener("click", event => {
			if (event.target === e.modal) this.close();
		});
		document.addEventListener("keydown", event => {
			if (event.key === "Escape" && !e.modal.hidden) this.close();
		});

		e.load.addEventListener("click", () => this.#loadFromInput());
		// Clicking the field lists every sheet with a picture; choosing one (or Enter on a typed name) loads it
		this.#sheetPicker = new SheetPicker(e.sheetInput, {
			getCatalog: () => this.#charsets,
			getGameId: () => this.#gameId,
			onPick: sheet => {
				this.#origin = null;
				this.#loadSheet(sheet);
			}
		});

		e.zoomIn.addEventListener("click", () => this.#setZoom(ZOOM_DOUBLE));
		e.zoomOut.addEventListener("click", () => this.#setZoom(ZOOM_NORMAL));

		e.stage.addEventListener("pointerdown", event => this.#onPointerDown(event));
		e.stage.addEventListener("pointermove", event => this.#onPointerMove(event));
		e.stage.addEventListener("pointerup", event => this.#onPointerUp(event));
		e.stage.addEventListener("pointercancel", () => this.#cancelDrag());
		e.stage.addEventListener("pointerleave", () => this.#setHover(null));

		e.clear.addEventListener("click", () => {
			if (this.#directional) {
				this.#dirFrames.fill(null);
				this.#dirSlot = 0;
			} else {
				this.#frames = [];
				this.#selected = -1;
			}
			this.#framesChanged();
		});

		e.enabled.addEventListener("change", () => {
			this.#enabled = e.enabled.checked;
			this.#sync();
		});

		e.directional?.addEventListener("change", () => {
			this.#directional = e.directional.checked;
			this.#setStatus("");
			this.#framesChanged();
		});

		e.save?.addEventListener("click", () => this.#saveSet());
		e.setName?.addEventListener("keydown", event => {
			if (event.key === "Enter") {
				event.preventDefault();
				this.#saveSet();
			}
		});
	}

	/** Tells the editor which game it works on (the sprite picker needs it before it is opened). */
	attach(gameId, gameIndexPromise) {
		if (gameIndexPromise !== this.#indexPromise) {
			this.#catalogPromise = null;
		}
		this.#gameId = gameId;
		this.#indexPromise = gameIndexPromise;
	}

	#ensureCatalog() {
		if (!this.#catalogPromise) {
			this.#catalogPromise = loadCharsetCatalog(this.#indexPromise).then(catalog => {
				this.#charsets = catalog;
				// The list may have been opened before the sheets were there
				this.#sheetPicker.refresh();
			});
		}
		return this.#catalogPromise;
	}

	/**
	 * Uses a saved set: shows it in the editor and tells the game. The window does
	 * not have to be open. enable: true/false to turn the frames on/off, nothing to
	 * leave the switch as it is.
	 */
	async applySet(set, { enable } = {}) {
		await this.#ensureCatalog();
		const found = findSheet(this.#charsets, set.sheet);
		if (!found) {
			this.#setStatus(t("frames.error.load"), true);
			return false;
		}
		if (found.sheet !== this.#sheet || !this.#image) {
			this.#origin = null;
			await this.#loadSheet(found.sheet);
			if (this.#sheet !== found.sheet) return false;
		}
		const frames = set.frames.map(frame => ({ col: frame.col, row: frame.row }));
		this.#directional = !!set.directional && frames.length === DIRECTIONAL_FRAMES;
		if (this.#directional) {
			this.#dirFrames = frames;
			this.#dirSlot = 0;
		} else {
			this.#frames = frames;
		}
		this.#selected = -1;
		if (enable !== undefined) this.#enabled = enable;
		this.#elements.setName && (this.#elements.setName.value = set.name || "");
		this.#renderAll();
		this.#restartPreview();
		this.#sync();
		return true;
	}

	/** Turns the custom frames off, keeping the list. */
	disable() {
		this.#enabled = false;
		this.#updateControls();
		this.#sync();
	}

	/** The frames being edited, if they can be used: {frames, directional}, or null. */
	#usable() {
		if (this.#directional) {
			if (this.#dirFrames.some(frame => !frame)) return null;
			return { frames: this.#dirFrames.map(frame => ({ ...frame })), directional: true };
		}
		if (this.#frames.length === 0) return null;
		return { frames: this.#frames.map(frame => ({ ...frame })), directional: false };
	}

	#dirCount() {
		return this.#dirFrames.filter(Boolean).length;
	}

	/** The sheet and frames the game is showing right now, or null. */
	activeSet() {
		const usable = this.#enabled ? this.#usable() : null;
		return usable ? { sheet: this.#sheet, ...usable } : null;
	}

	isActive(set) {
		const active = this.activeSet();
		return !!active && foldSheetName(active.sheet) === foldSheetName(set.sheet) && sameSet(active, set);
	}

	#saveSet() {
		if (!this.#frameSets || !this.#sheet) return;
		const usable = this.#usable();
		if (!usable) {
			if (this.#directional) this.#setStatus(t("frames.directional.incomplete", { count: this.#dirCount() }), true);
			return;
		}
		const name = this.#elements.setName?.value.trim() ||
			t("frames.sets.defaultName", { sheet: this.#sheet, count: usable.frames.length });
		const saved = this.#frameSets.add({ name, sheet: this.#sheet, ...usable });
		this.#setStatus(saved ? t("frames.sets.saved") : t("frames.sets.full"), !saved);
	}

	/**
	 * @param {string} gameId
	 * @param {Promise<object>} gameIndexPromise - The game's index.json.
	 * @param {{sheet: string, index?: number}|null} target - Sheet to show (and the
	 *   sprite of the picker it comes from). Without it the work in progress stays.
	 */
	async open(gameId, gameIndexPromise, target = null) {
		this.attach(gameId, gameIndexPromise);
		this.#elements.modal.hidden = false;
		this.#setStatus("");

		await this.#ensureCatalog();

		const targetSheet = target?.sheet ? findSheet(this.#charsets, target.sheet) : null;
		if (targetSheet) {
			this.#origin = Number.isInteger(target.index) ? target.index : null;
			if (targetSheet.sheet !== this.#sheet) {
				await this.#loadSheet(targetSheet.sheet);
			} else {
				this.#elements.sheetInput.value = this.#sheet;
				this.#renderAll();
			}
			this.#scrollToOrigin();
		} else {
			// Keep the work in progress
			this.#elements.sheetInput.value = this.#sheet;
			this.#renderAll();
		}
		this.#startPreview();
	}

	close() {
		this.#elements.modal.hidden = true;
		this.#sheetPicker.close();
		this.#cancelDrag();
		this.#stopPreview();
	}

	// ---------- sheets ----------

	#loadFromInput() {
		const found = findSheet(this.#charsets, this.#elements.sheetInput.value.trim());
		if (!found) {
			this.#setStatus(t("frames.error.load"), true);
			return;
		}
		this.#origin = null;
		this.#loadSheet(found.sheet);
	}

	async #loadSheet(name) {
		const found = findSheet(this.#charsets, name);
		if (!found) return;
		// The name as the catalog has it, the one the game is told
		const { sheet, filename } = found;
		const loadId = ++this.#loadId;

		try {
			const image = await loadCharsetImage(this.#gameId, filename);
			// A newer load started meanwhile
			if (loadId !== this.#loadId) return;

			const changed = sheet !== this.#sheet;
			this.#sheet = sheet;
			this.#image = image;
			this.#cell = gridFor(image.width, image.height);
			this.#elements.sheetInput.value = sheet;
			if (changed) {
				// The frames belong to the old sheet
				this.#frames = [];
				this.#selected = -1;
				this.#framesChanged();
			}
			this.#renderAll();
			if (!this.#cell) this.#setStatus(t("frames.error.grid"), true);
		} catch (error) {
			console.warn(`Could not load sheet ${sheet}:`, error);
			if (loadId === this.#loadId) this.#setStatus(t("frames.error.load"), true);
		}
	}

	// ---------- view ----------

	// Keeps the part of the sheet that is in the middle of the view in the middle
	#setZoom(zoom) {
		if (zoom === this.#zoom) return;
		const viewport = this.#elements.viewport;
		const ratio = zoom / this.#zoom;
		const centerX = viewport.scrollLeft + viewport.clientWidth / 2;
		const centerY = viewport.scrollTop + viewport.clientHeight / 2;
		this.#zoom = zoom;
		this.#renderStage();
		viewport.scrollLeft = centerX * ratio - viewport.clientWidth / 2;
		viewport.scrollTop = centerY * ratio - viewport.clientHeight / 2;
	}

	#renderAll() {
		this.#renderStage();
		this.#renderList();
		this.#updateControls();
	}

	#renderStage() {
		const { stage, sheetCanvas, zoomLabel } = this.#elements;
		zoomLabel.textContent = `${this.#zoom / ZOOM_NORMAL}x`;
		this.#elements.zoomIn.disabled = this.#zoom === ZOOM_DOUBLE;
		this.#elements.zoomOut.disabled = this.#zoom === ZOOM_NORMAL;

		if (!this.#image) {
			sheetCanvas.width = 0;
			sheetCanvas.height = 0;
			stage.style.width = "0";
			stage.style.height = "0";
			this.#renderRects();
			return;
		}
		const width = this.#image.width;
		const height = this.#image.height;
		// The canvas keeps the size of the sheet; the browser scales it up, so a
		// large sheet at a high zoom does not need a huge canvas.
		if (sheetCanvas.width !== width || sheetCanvas.height !== height) {
			sheetCanvas.width = width;
			sheetCanvas.height = height;
		}
		const ctx = sheetCanvas.getContext("2d");
		ctx.clearRect(0, 0, width, height);
		ctx.drawImage(this.#image, 0, 0);

		stage.style.width = `${width * this.#zoom}px`;
		stage.style.height = `${height * this.#zoom}px`;
		sheetCanvas.style.width = `${width * this.#zoom}px`;
		sheetCanvas.style.height = `${height * this.#zoom}px`;

		// Lines between frames, and thicker ones between sprites, like the RPG Maker
		// editor. The grid is drawn by the browser from the size of one frame.
		if (this.#cell) {
			stage.style.setProperty("--frame-w", `${this.#cell.width * this.#zoom}px`);
			stage.style.setProperty("--frame-h", `${this.#cell.height * this.#zoom}px`);
		}
		stage.classList.toggle("frames-has-grid", !!this.#cell);
		this.#renderRects();
	}

	// Places a box on a frame of the grid, or on several (a block of frames)
	#placeBox(box, first, last = first) {
		const z = this.#zoom;
		const cell = this.#cell;
		const col = Math.min(first.col, last.col);
		const row = Math.min(first.row, last.row);
		const cols = Math.abs(last.col - first.col) + 1;
		const rows = Math.abs(last.row - first.row) + 1;
		box.style.left = `${col * cell.width * z}px`;
		box.style.top = `${row * cell.height * z}px`;
		box.style.width = `${cols * cell.width * z}px`;
		box.style.height = `${rows * cell.height * z}px`;
	}

	// The sprite (3 x 4 frames) the sheet was opened from. A sheet holds 8 of them,
	// 4 across and 2 down, like in the picker.
	#renderOrigin() {
		const stage = this.#elements.stage;
		stage.querySelectorAll(".frames-origin").forEach(box => box.remove());
		if (!this.#cell || this.#origin === null || this.#origin < 0 || this.#origin > 7) return;
		const box = document.createElement("div");
		box.className = "frames-origin";
		const col = (this.#origin % SPRITES_PER_ROW) * SPRITE_COLUMNS;
		const row = Math.floor(this.#origin / SPRITES_PER_ROW) * SPRITE_ROWS;
		this.#placeBox(box, { col, row }, { col: col + SPRITE_COLUMNS - 1, row: row + SPRITE_ROWS - 1 });
		stage.appendChild(box);
	}

	#scrollToOrigin() {
		if (!this.#cell || this.#origin === null || this.#origin < 0 || this.#origin > 7) return;
		const viewport = this.#elements.viewport;
		const col = (this.#origin % SPRITES_PER_ROW) * SPRITE_COLUMNS;
		const row = Math.floor(this.#origin / SPRITES_PER_ROW) * SPRITE_ROWS;
		viewport.scrollLeft = Math.max(0, col * this.#cell.width * this.#zoom - 16);
		viewport.scrollTop = Math.max(0, row * this.#cell.height * this.#zoom - 16);
	}

	// One box on every frame that is used, with the places it has in the list (a
	// frame can be used more than once, like 1-2-3-2 for a walk)
	#renderRects() {
		const stage = this.#elements.stage;
		stage.querySelectorAll(".frames-rect:not(.frames-band), .frames-origin").forEach(box => box.remove());
		if (!this.#cell) return;
		this.#renderOrigin();

		const places = new Map();
		const list = this.#directional ? this.#dirFrames : this.#frames;
		list.forEach((frame, index) => {
			if (!frame) return;
			const key = `${frame.col},${frame.row}`;
			if (!places.has(key)) places.set(key, { frame, indexes: [] });
			places.get(key).indexes.push(index);
		});
		// A directional place is shown as its direction and step: "↓2"
		const placeName = index => (this.#directional
			? `${DIRECTION_ARROWS[Math.floor(index / STEPS)]}${(index % STEPS) + 1}`
			: String(index + 1));
		const selected = this.#directional ? this.#dirSlot : this.#selected;
		for (const { frame, indexes } of places.values()) {
			const box = document.createElement("div");
			box.className = "frames-rect";
			box.classList.toggle("selected", indexes.includes(selected));
			const label = document.createElement("span");
			label.textContent = indexes.map(placeName).join(",");
			box.appendChild(label);
			this.#placeBox(box, frame);
			stage.appendChild(box);
		}
	}

	#renderList() {
		const list = this.#elements.list;
		const grid = this.#elements.dirGrid;
		if (this.#elements.directional) this.#elements.directional.checked = this.#directional;
		list.hidden = this.#directional;
		if (grid) grid.hidden = !this.#directional;
		list.replaceChildren();
		if (this.#directional) {
			this.#renderDirGrid();
			return;
		}

		if (this.#frames.length === 0) {
			const empty = document.createElement("li");
			empty.className = "frames-empty";
			empty.textContent = t("frames.list.empty");
			list.appendChild(empty);
			return;
		}

		this.#frames.forEach((frame, index) => {
			const row = document.createElement("li");
			row.className = "frames-row";
			row.classList.toggle("selected", index === this.#selected);
			row.addEventListener("click", () => this.#select(index));

			const number = document.createElement("span");
			number.className = "frames-number";
			number.textContent = String(index + 1);

			const thumb = document.createElement("canvas");
			thumb.className = "frames-thumb";
			this.#drawThumb(thumb, frame);

			const place = describeFrame(frame);
			const label = document.createElement("span");
			label.className = "frames-label";
			label.textContent = t("frames.label", place);

			const buttons = document.createElement("span");
			buttons.className = "frames-buttons";
			buttons.append(
				this.#rowButton("↑", t("frames.moveUp"), index === 0, () => this.#move(index, -1)),
				this.#rowButton("↓", t("frames.moveDown"), index === this.#frames.length - 1, () => this.#move(index, 1)),
				this.#rowButton("×", t("frames.remove"), false, () => this.#remove(index))
			);

			row.append(number, thumb, label, buttons);
			list.appendChild(row);
		});
	}

	// The multi-directional set: a row per direction (up, right, down, left), 3 steps in each.
	// A place is picked by clicking it; a frame clicked on the sheet goes there.
	#renderDirGrid() {
		const grid = this.#elements.dirGrid;
		if (!grid) return;
		grid.replaceChildren();
		DIRECTIONS.forEach((direction, row) => {
			const line = document.createElement("div");
			line.className = "frames-dir-row";
			const name = document.createElement("span");
			name.className = "frames-dir-name";
			name.textContent = `${DIRECTION_ARROWS[row]} ${t(`frames.directional.${direction}`)}`;
			line.appendChild(name);
			for (let step = 0; step < STEPS; step++) {
				const index = row * STEPS + step;
				const frame = this.#dirFrames[index];
				const slot = document.createElement("button");
				slot.type = "button";
				slot.className = "frames-dir-slot";
				slot.classList.toggle("selected", index === this.#dirSlot);
				slot.classList.toggle("empty", !frame);
				const label = t("frames.directional.slot", { direction: t(`frames.directional.${direction}`), step: step + 1 });
				slot.title = label;
				slot.setAttribute("aria-label", label);
				slot.setAttribute("aria-pressed", String(index === this.#dirSlot));
				if (frame) {
					const thumb = document.createElement("canvas");
					thumb.className = "frames-thumb";
					this.#drawThumb(thumb, frame);
					slot.appendChild(thumb);
				} else {
					const plus = document.createElement("span");
					plus.className = "frames-dir-plus";
					plus.textContent = "+";
					slot.appendChild(plus);
				}
				const number = document.createElement("span");
				number.className = "frames-dir-step";
				number.textContent = String(step + 1);
				slot.appendChild(number);
				slot.addEventListener("click", () => {
					this.#dirSlot = index;
					this.#renderRects();
					this.#renderDirGrid();
				});
				if (frame) {
					const remove = document.createElement("span");
					remove.className = "frames-dir-remove";
					remove.textContent = "×";
					remove.title = t("frames.remove");
					remove.addEventListener("click", event => {
						event.stopPropagation();
						this.#dirFrames[index] = null;
						this.#dirSlot = index;
						this.#framesChanged();
					});
					slot.appendChild(remove);
				}
				line.appendChild(slot);
			}
			grid.appendChild(line);
		});
		const hint = document.createElement("p");
		hint.className = "frames-dir-hint";
		hint.textContent = t("frames.directional.hint", { count: this.#dirCount() });
		grid.appendChild(hint);
	}

	#rowButton(text, label, disabled, onClick) {
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = text;
		button.title = label;
		button.setAttribute("aria-label", label);
		button.disabled = disabled;
		button.addEventListener("click", event => {
			event.stopPropagation();
			onClick();
		});
		return button;
	}

	#drawThumb(canvas, frame) {
		const cell = this.#cell;
		if (!cell || !this.#image) return;
		const scale = Math.min(THUMB_BOX / cell.width, THUMB_BOX / cell.height);
		const width = Math.max(1, Math.round(cell.width * scale));
		const height = Math.max(1, Math.round(cell.height * scale));
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		ctx.imageSmoothingEnabled = false;
		ctx.clearRect(0, 0, width, height);
		ctx.drawImage(
			this.#image,
			frame.col * cell.width, frame.row * cell.height, cell.width, cell.height,
			0, 0, width, height
		);
	}

	#updateControls() {
		const hasFrames = this.#directional ? this.#dirCount() > 0 : this.#frames.length > 0;
		this.#elements.clear.disabled = !hasFrames;
		this.#elements.enabled.disabled = !hasFrames && !this.#enabled;
		this.#elements.enabled.checked = this.#enabled;
		if (this.#elements.directional) this.#elements.directional.checked = this.#directional;
		if (this.#elements.save) this.#elements.save.disabled = !this.#usable() || !this.#frameSets;
	}

	#setStatus(message, isError = false) {
		this.#elements.status.textContent = message;
		this.#elements.status.classList.toggle("error", isError);
	}

	// ---------- frames ----------

	#select(index) {
		if (this.#selected === index) return;
		this.#selected = index;
		this.#renderRects();
		this.#elements.list.querySelectorAll(".frames-row").forEach((row, i) => {
			row.classList.toggle("selected", i === index);
		});
	}

	#move(index, direction) {
		const target = index + direction;
		if (target < 0 || target >= this.#frames.length) return;
		[this.#frames[index], this.#frames[target]] = [this.#frames[target], this.#frames[index]];
		this.#selected = target;
		this.#framesChanged();
	}

	#remove(index) {
		this.#frames.splice(index, 1);
		this.#selected = Math.min(this.#selected, this.#frames.length - 1);
		this.#framesChanged();
	}

	// Adds frames at the end of the list, up to the limit
	#add(frames) {
		if (this.#directional) {
			this.#addDirectional(frames);
			return;
		}
		const room = MAX_FRAMES - this.#frames.length;
		if (room <= 0) {
			this.#setStatus(t("frames.status.full", { max: MAX_FRAMES }), true);
			return;
		}
		this.#frames.push(...frames.slice(0, room));
		this.#selected = this.#frames.length - 1;
		this.#framesChanged();
		if (frames.length > room) {
			this.#setStatus(t("frames.status.full", { max: MAX_FRAMES }), true);
		}
	}

	// Multi-directional: the frames go to the places from the chosen one on, in reading order.
	// A whole sprite (3 x 4 frames, dragged over) fills every place, each row its direction.
	#addDirectional(frames) {
		let start = frames.length >= DIRECTIONAL_FRAMES ? 0 : this.#dirSlot;
		const count = Math.min(frames.length, DIRECTIONAL_FRAMES - start);
		for (let i = 0; i < count; i++) {
			this.#dirFrames[start + i] = { col: frames[i].col, row: frames[i].row };
		}
		// Next: the first empty place after them, or the one after the last filled
		const after = start + count;
		const empty = this.#dirFrames.findIndex((frame, index) => !frame && index >= after);
		const anyEmpty = this.#dirFrames.findIndex(frame => !frame);
		this.#dirSlot = empty >= 0 ? empty : anyEmpty >= 0 ? anyEmpty : Math.min(after, DIRECTIONAL_FRAMES - 1);
		this.#framesChanged();
	}

	// The list of frames changed: show it and tell the game
	#framesChanged() {
		this.#renderRects();
		this.#renderList();
		this.#updateControls();
		this.#restartPreview();
		this.#scheduleApply();
	}

	// ---------- choosing frames on the sheet ----------

	// Frame of the grid under the pointer
	#frameAt(event) {
		const box = this.#elements.stage.getBoundingClientRect();
		const col = Math.floor((event.clientX - box.left) / (this.#cell.width * this.#zoom));
		const row = Math.floor((event.clientY - box.top) / (this.#cell.height * this.#zoom));
		return {
			col: Math.min(GRID_COLUMNS - 1, Math.max(0, col)),
			row: Math.min(GRID_ROWS - 1, Math.max(0, row))
		};
	}

	#setHover(frame) {
		const stage = this.#elements.stage;
		if (!frame || this.#drag) {
			this.#hover?.remove();
			this.#hover = null;
			return;
		}
		if (!this.#hover) {
			this.#hover = document.createElement("div");
			this.#hover.className = "frames-hover";
			stage.appendChild(this.#hover);
		}
		this.#placeBox(this.#hover, frame);
	}

	#onPointerDown(event) {
		if (!this.#image || !this.#cell || event.button !== 0) return;
		event.preventDefault();
		// Keeps the drag going when the pointer leaves the sheet. Not essential.
		try {
			this.#elements.stage.setPointerCapture(event.pointerId);
		} catch {
			// The pointer is not active (some devices)
		}
		const start = this.#frameAt(event);
		const band = document.createElement("div");
		band.className = "frames-rect frames-band";
		this.#elements.stage.appendChild(band);
		this.#drag = { start, end: start, band, pointerId: event.pointerId };
		this.#setHover(null);
		this.#placeBox(band, start);
		this.#setStatus("");
	}

	#onPointerMove(event) {
		if (!this.#cell || !this.#image) return;
		if (!this.#drag) {
			this.#setHover(this.#frameAt(event));
			return;
		}
		if (event.pointerId !== this.#drag.pointerId) return;
		this.#drag.end = this.#frameAt(event);
		this.#placeBox(this.#drag.band, this.#drag.start, this.#drag.end);
	}

	// A click adds the frame; dragging over a block adds all of its frames in
	// reading order
	#onPointerUp(event) {
		const drag = this.#drag;
		if (!drag || event.pointerId !== drag.pointerId) return;
		const end = this.#frameAt(event);
		this.#cancelDrag();
		this.#add(framesBetween(drag.start, end));
	}

	#cancelDrag() {
		if (!this.#drag) return;
		this.#drag.band.remove();
		this.#drag = null;
	}

	// ---------- preview ----------

	#startPreview() {
		this.#stopPreview();
		this.#previewStart = performance.now();
		const step = now => {
			// Keep the loop alive whatever happens while drawing
			this.#previewId = requestAnimationFrame(step);
			this.#drawPreview(now);
		};
		this.#previewId = requestAnimationFrame(step);
	}

	#restartPreview() {
		this.#previewStart = performance.now();
	}

	#stopPreview() {
		if (this.#previewId !== null) {
			cancelAnimationFrame(this.#previewId);
			this.#previewId = null;
		}
	}

	// Plays the frames in order, like the game does while walking. A multi-directional set
	// walks a few steps facing each way in turn.
	#drawPreview(now) {
		const canvas = this.#elements.preview;
		const ctx = canvas.getContext("2d");
		const frames = this.#directional ? this.#dirFrames : this.#frames;
		const cell = this.#cell;
		if (!this.#image || !cell || !frames.some(Boolean)) {
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			return;
		}
		const scale = Math.max(1, Math.min(5, Math.floor(PREVIEW_BOX / Math.max(cell.width, cell.height))));
		if (canvas.width !== cell.width * scale || canvas.height !== cell.height * scale) {
			canvas.width = cell.width * scale;
			canvas.height = cell.height * scale;
		}
		// The animation timestamp can be a hair older than the restart time
		const elapsed = Math.max(0, now - this.#previewStart);
		const tick = Math.floor(elapsed / PREVIEW_FRAME_MS);
		const frame = this.#directional
			? frames[PREVIEW_TURNS[Math.floor(tick / (PREVIEW_WALK.length * PREVIEW_WALKS_PER_TURN)) % PREVIEW_TURNS.length] * STEPS +
				PREVIEW_WALK[tick % PREVIEW_WALK.length]]
			: frames[tick % frames.length];
		if (!frame) {
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			return;
		}
		ctx.imageSmoothingEnabled = false;
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(
			this.#image,
			frame.col * cell.width, frame.row * cell.height, cell.width, cell.height,
			0, 0, canvas.width, canvas.height
		);
	}

	// ---------- the game ----------

	#scheduleApply() {
		clearTimeout(this.#applyTimer);
		this.#applyTimer = setTimeout(() => this.#sync(), APPLY_DELAY_MS);
	}

	// Makes the game match the switch and the list
	#sync() {
		clearTimeout(this.#applyTimer);
		const api = this.#getPlayerFrame()?.contentWindow?.easyrpgPlayer;

		if (!this.#enabled) {
			api?.clearOwnCustomFrames?.();
			this.#setStatus(t("frames.status.off"));
			return;
		}
		if (typeof api?.setOwnCustomFrames !== "function") {
			this.#enabled = false;
			this.#updateControls();
			this.#setStatus(t("frames.status.unsupported"), true);
			return;
		}
		const usable = this.#usable();
		if (!usable) {
			api.clearOwnCustomFrames?.();
			this.#setStatus(this.#directional
				? t("frames.directional.incomplete", { count: this.#dirCount() })
				: t("frames.status.none"));
			return;
		}
		if (api.setOwnCustomFrames(this.#sheet, framesSpec(usable.frames, usable.directional))) {
			this.#setStatus(usable.directional ? t("frames.directional.on") : t("frames.status.on", { count: usable.frames.length }));
		} else {
			this.#setStatus(t("frames.status.invalid"), true);
		}
	}
}
