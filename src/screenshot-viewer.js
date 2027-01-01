import { t } from "./i18n.js";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;
const WHEEL_ZOOM_STEP = 1.15;
const DOUBLE_CLICK_ZOOM = 2.5;
const PAN_KEY_STEP = 40;
const DRAG_THRESHOLD_PX = 4;

/**
 * Fullscreen-backdrop screenshot viewer with zoom and pan support.
 *
 * Used when clicking a screenshot in chat or in the saved screenshots window.
 */
export class ScreenshotViewerController {
	#elements = {};
	#scale = 1;
	#panX = 0;
	#panY = 0;
	#pointers = new Map();
	#dragMoved = false;
	#pinchStartDist = 0;
	#pinchStartScale = 1;

	/**
	 * @param {Object} elements - DOM element references.
	 * @param {HTMLElement} elements.modal
	 * @param {HTMLElement} elements.viewport
	 * @param {HTMLImageElement} elements.image
	 * @param {HTMLButtonElement} [elements.zoomIn]
	 * @param {HTMLButtonElement} [elements.zoomOut]
	 * @param {HTMLButtonElement} [elements.zoomReset]
	 * @param {HTMLButtonElement} [elements.close]
	 */
	constructor(elements) {
		this.#elements = elements;

		this.#elements.close?.addEventListener("click", () => this.close());
		this.#elements.zoomIn?.addEventListener("click", () => this.#zoomBy(ZOOM_STEP));
		this.#elements.zoomOut?.addEventListener("click", () => this.#zoomBy(1 / ZOOM_STEP));
		this.#elements.zoomReset?.addEventListener("click", () => this.reset());

		const viewport = this.#elements.viewport;
		if (viewport) {
			viewport.addEventListener("wheel", (event) => this.#onWheel(event), { passive: false });
			viewport.addEventListener("dblclick", (event) => this.#onDoubleClick(event));
			viewport.addEventListener("pointerdown", (event) => this.#onPointerDown(event));
			viewport.addEventListener("pointermove", (event) => this.#onPointerMove(event));
			viewport.addEventListener("pointerup", (event) => this.#onPointerUp(event));
			viewport.addEventListener("pointercancel", (event) => this.#onPointerUp(event));
		}

		document.addEventListener("keydown", (event) => this.#onKeyDown(event));
	}

	get isOpen() {
		return Boolean(this.#elements.modal && !this.#elements.modal.hidden);
	}

	/**
	 * Open the viewer with the given image URL.
	 *
	 * @param {string} src
	 * @param {string} [alt]
	 */
	open(src, alt = "") {
		if (!src || !this.#elements.modal || !this.#elements.image) {
			return;
		}
		this.#pointers.clear();
		this.#dragMoved = false;
		this.#elements.image.src = src;
		this.#elements.image.alt = alt || t("screenshot.viewer.alt");
		this.#elements.modal.hidden = false;
		this.reset();
		this.#elements.close?.focus();
	}

	close() {
		if (!this.isOpen) {
			return;
		}
		this.#pointers.clear();
		this.#dragMoved = false;
		this.#elements.viewport?.classList.remove("is-dragging");
		this.#elements.modal.hidden = true;
		this.#elements.image?.removeAttribute("src");
	}

	reset() {
		this.#scale = 1;
		this.#panX = 0;
		this.#panY = 0;
		this.#applyTransform();
	}

	#clampScale(value) {
		return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
	}

	#applyTransform() {
		const image = this.#elements.image;
		if (image) {
			image.style.transform = `translate(${this.#panX}px, ${this.#panY}px) scale(${this.#scale})`;
		}
		if (this.#elements.zoomReset) {
			this.#elements.zoomReset.textContent = `${Math.round(this.#scale * 100)}%`;
		}
		if (this.#elements.zoomIn) {
			this.#elements.zoomIn.disabled = this.#scale >= MAX_ZOOM;
		}
		if (this.#elements.zoomOut) {
			this.#elements.zoomOut.disabled = this.#scale <= MIN_ZOOM;
		}
		this.#elements.viewport?.classList.toggle("is-zoomed", this.#scale > 1);
	}

	#zoomAt(targetScale, clientX, clientY) {
		const viewport = this.#elements.viewport;
		if (!viewport) return;

		const nextScale = this.#clampScale(targetScale);
		if (nextScale === this.#scale) return;

		const rect = viewport.getBoundingClientRect();
		const cx = clientX - (rect.left + rect.width / 2);
		const cy = clientY - (rect.top + rect.height / 2);

		const ratio = nextScale / this.#scale;
		this.#panX = cx - (cx - this.#panX) * ratio;
		this.#panY = cy - (cy - this.#panY) * ratio;
		this.#scale = nextScale;
		this.#applyTransform();
	}

	#zoomBy(factor) {
		const viewport = this.#elements.viewport;
		if (!viewport) return;
		const rect = viewport.getBoundingClientRect();
		this.#zoomAt(this.#scale * factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
	}

	#onWheel(event) {
		if (!this.isOpen) return;
		event.preventDefault();
		const factor = event.deltaY < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP;
		this.#zoomAt(this.#scale * factor, event.clientX, event.clientY);
	}

	#onDoubleClick(event) {
		if (!this.isOpen) return;
		if (this.#scale > 1.05) {
			this.reset();
		} else {
			this.#zoomAt(DOUBLE_CLICK_ZOOM, event.clientX, event.clientY);
		}
	}

	#onPointerDown(event) {
		if (!this.isOpen || event.button > 0) return;
		const viewport = this.#elements.viewport;
		if (!viewport) return;

		if (event.target === this.#elements.image) {
			event.preventDefault();
		}

		this.#pointers.set(event.pointerId, {
			x: event.clientX,
			y: event.clientY,
			startX: event.clientX,
			startY: event.clientY,
		});
		viewport.setPointerCapture?.(event.pointerId);

		if (this.#pointers.size === 1) {
			this.#dragMoved = false;
			viewport.classList.add("is-dragging");
		} else if (this.#pointers.size === 2) {
			this.#dragMoved = true;
			const [a, b] = Array.from(this.#pointers.values());
			this.#pinchStartDist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
			this.#pinchStartScale = this.#scale;
		}
	}

	#onPointerMove(event) {
		const prev = this.#pointers.get(event.pointerId);
		if (!prev) return;

		if (this.#pointers.size === 2) {
			const otherEntry = Array.from(this.#pointers.entries()).find(([id]) => id !== event.pointerId);
			if (!otherEntry) return;
			const other = otherEntry[1];
			const prevMidX = (prev.x + other.x) / 2;
			const prevMidY = (prev.y + other.y) / 2;

			prev.x = event.clientX;
			prev.y = event.clientY;

			const nextMidX = (prev.x + other.x) / 2;
			const nextMidY = (prev.y + other.y) / 2;
			this.#panX += nextMidX - prevMidX;
			this.#panY += nextMidY - prevMidY;

			const dist = Math.hypot(other.x - prev.x, other.y - prev.y) || 1;
			const targetScale = this.#pinchStartScale * (dist / this.#pinchStartDist);
			this.#zoomAt(targetScale, nextMidX, nextMidY);
			return;
		}

		if (this.#pointers.size === 1) {
			const dx = event.clientX - prev.x;
			const dy = event.clientY - prev.y;
			prev.x = event.clientX;
			prev.y = event.clientY;

			if (
				!this.#dragMoved &&
				Math.hypot(event.clientX - prev.startX, event.clientY - prev.startY) > DRAG_THRESHOLD_PX
			) {
				this.#dragMoved = true;
			}

			if (this.#dragMoved) {
				this.#panX += dx;
				this.#panY += dy;
				this.#applyTransform();
			}
		}
	}

	#onPointerUp(event) {
		const hadPointer = this.#pointers.delete(event.pointerId);
		if (!hadPointer) return;

		const viewport = this.#elements.viewport;
		if (viewport?.hasPointerCapture?.(event.pointerId)) {
			viewport.releasePointerCapture(event.pointerId);
		}

		if (this.#pointers.size === 0) {
			viewport?.classList.remove("is-dragging");
			if (
				event.type === "pointerup" &&
				!this.#dragMoved &&
				event.target === viewport
			) {
				this.close();
			}
		} else if (this.#pointers.size === 1) {
			const remaining = Array.from(this.#pointers.values())[0];
			remaining.startX = remaining.x;
			remaining.startY = remaining.y;
		}
	}

	#onKeyDown(event) {
		if (!this.isOpen) return;

		if (event.key === "Escape") {
			event.preventDefault();
			this.close();
			return;
		}

		if (event.key === "+" || event.key === "=") {
			event.preventDefault();
			this.#zoomBy(ZOOM_STEP);
		} else if (event.key === "-" || event.key === "_") {
			event.preventDefault();
			this.#zoomBy(1 / ZOOM_STEP);
		} else if (event.key === "0") {
			event.preventDefault();
			this.reset();
		} else if (event.key === "ArrowLeft") {
			event.preventDefault();
			this.#panX += PAN_KEY_STEP;
			this.#applyTransform();
		} else if (event.key === "ArrowRight") {
			event.preventDefault();
			this.#panX -= PAN_KEY_STEP;
			this.#applyTransform();
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			this.#panY += PAN_KEY_STEP;
			this.#applyTransform();
		} else if (event.key === "ArrowDown") {
			event.preventDefault();
			this.#panY -= PAN_KEY_STEP;
			this.#applyTransform();
		}
	}
}
