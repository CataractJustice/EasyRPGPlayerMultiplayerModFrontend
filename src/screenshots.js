import { SCREENSHOTS_PER_PAGE } from "./config.js";
import { getSavedCaptures, deleteCapture } from "./api-captures.js";
import { renderCaptureToPng } from "./capture-render.js";
import { createSendIcon } from "./sprite-share.js";
import { t } from "./i18n.js";

/**
 * Controller for the saved screenshots modal.
 *
 * Shows the current account's saved captures for a single game in a 3x3 grid
 * (max 9 per page) with previous/next pagination. Each thumbnail is rendered
 * lazily from its binary frame buffer via the Emscripten player.
 */
export class ScreenshotsController {
	#gameId = null;
	#pageIndex = 0;
	#captures = [];
	#renderId = 0;
	#elements = {};
	#getPlayerFrame = null;
	#onAddToChat = null;
	#onOpenScreenshot = null;
	#pendingDeleteId = null;

	/**
	 * @param {Object} elements - DOM element references.
	 * @param {HTMLElement} elements.modal
	 * @param {HTMLElement} elements.grid
	 * @param {HTMLElement} elements.page
	 * @param {HTMLButtonElement} elements.prev
	 * @param {HTMLButtonElement} elements.next
	 * @param {HTMLButtonElement} elements.close
	 * @param {Function} getPlayerFrame - Returns the player iframe element.
	 * @param {Function} [onAddToChat] - Called with (captureId, imageSrc) when adding to chat.
	 * @param {Function} [onOpenScreenshot] - Called with (imageSrc, alt) when opening a screenshot.
	 */
	constructor(elements, getPlayerFrame, onAddToChat = null, onOpenScreenshot = null) {
		this.#elements = elements;
		this.#getPlayerFrame = getPlayerFrame;
		this.#onAddToChat = onAddToChat;
		this.#onOpenScreenshot = onOpenScreenshot;

		this.#elements.prev.addEventListener("click", () => this.#prevPage());
		this.#elements.next.addEventListener("click", () => this.#nextPage());
		this.#elements.close.addEventListener("click", () => this.close());

		this.#elements.confirmOk?.addEventListener("click", () => this.#confirmDelete());
		this.#elements.confirmCancel?.addEventListener("click", () => this.#cancelDelete());
		this.#elements.confirmDialog?.addEventListener("cancel", (event) => {
			event.preventDefault();
			this.#cancelDelete();
		});
		this.#elements.confirmDialog?.addEventListener("click", (event) => {
			if (event.target === this.#elements.confirmDialog) {
				this.#cancelDelete();
			}
		});

		this.#elements.modal.addEventListener("click", (event) => {
			if (event.target === this.#elements.modal) {
				this.close();
			}
		});

		document.addEventListener("keydown", (event) => {
			if (
				!event.defaultPrevented &&
				event.key === "Escape" &&
				!this.#elements.modal.hidden &&
				!this.#elements.confirmDialog?.open
			) {
				this.close();
			}
		});
	}

	async open(gameId) {
		if (!gameId) return;

		this.#gameId = gameId;
		this.#pageIndex = 0;
		this.#elements.modal.hidden = false;
		this.#setLoading(true);

		try {
			this.#captures = await getSavedCaptures(gameId);
			await this.#renderPage();
		} catch (error) {
			this.#cleanup();
			const message = document.createElement("p");
			message.className = "screenshots-empty";
			message.textContent = t("screenshots.error.load");
			this.#elements.grid.appendChild(message);
			console.error(error);
		} finally {
			this.#setLoading(false);
		}
	}

	close() {
		this.#cancelDelete();
		this.#elements.modal.hidden = true;
		this.#cleanup();
	}

	#setLoading(loading) {
		this.#elements.prev.disabled = loading;
		this.#elements.next.disabled = loading;
	}

	#cleanup() {
		this.#renderId++;
		this.#elements.grid.replaceChildren();
	}

	#totalPages() {
		return Math.max(1, Math.ceil(this.#captures.length / SCREENSHOTS_PER_PAGE));
	}

	#updatePagination() {
		const totalPages = this.#totalPages();
		this.#pageIndex = Math.min(this.#pageIndex, totalPages - 1);

		this.#elements.prev.disabled = this.#pageIndex === 0;
		this.#elements.next.disabled = this.#pageIndex >= totalPages - 1;

		const current = this.#elements.page?.querySelector("#screenshots-page-current");
		const total = this.#elements.page?.querySelector("#screenshots-page-total");
		if (current) current.textContent = String(this.#pageIndex + 1);
		if (total) total.textContent = ` / ${totalPages}`;
	}

	async #renderPage() {
		this.#cleanup();

		const renderId = this.#renderId;
		const totalPages = this.#totalPages();
		this.#pageIndex = Math.min(this.#pageIndex, totalPages - 1);

		const start = this.#pageIndex * SCREENSHOTS_PER_PAGE;
		const items = this.#captures.slice(start, start + SCREENSHOTS_PER_PAGE);

		this.#updatePagination();

		if (!items.length) {
			const empty = document.createElement("p");
			empty.className = "screenshots-empty";
			empty.textContent = t("screenshots.empty");
			this.#elements.grid.appendChild(empty);
			return;
		}

		// Always create a full 3x3 grid of cells so the layout stays stable.
		const cells = [];
		for (let i = 0; i < SCREENSHOTS_PER_PAGE; i++) {
			const cell = document.createElement("div");
			cell.className = "screenshot-cell";

			if (items[i]) {
				const capture = items[i];
				cell.dataset.captureId = capture.captureId;

				const placeholder = document.createElement("span");
				placeholder.className = "screenshot-cell-placeholder";
				placeholder.textContent = t("screenshots.loading");
				cell.appendChild(placeholder);

				const openButton = document.createElement("button");
				openButton.type = "button";
				openButton.className = "screenshot-cell-link";
				openButton.setAttribute("aria-label", t("screenshots.open"));
				openButton.addEventListener("click", () => {
					const image = cell.querySelector(".screenshot-cell-image");
					if (!image?.src) return;
					this.#onOpenScreenshot?.(image.src, image.alt || t("screenshots.alt"));
				});
				cell.appendChild(openButton);

				// Overlay action buttons (remove / add to chat).
				const actions = document.createElement("div");
				actions.className = "screenshot-cell-actions";

				const removeButton = document.createElement("button");
				removeButton.type = "button";
				removeButton.className = "screenshot-cell-action screenshot-cell-action--remove";
				removeButton.appendChild(this.#createTrashIcon());
				removeButton.setAttribute("aria-label", t("screenshots.remove"));
				removeButton.title = t("screenshots.remove");
				removeButton.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					const image = cell.querySelector(".screenshot-cell-image")?.src ?? "";
					this.#requestRemove(capture.captureId, event.shiftKey, image);
				});

				const downloadButton = document.createElement("button");
				downloadButton.type = "button";
				downloadButton.className = "screenshot-cell-action screenshot-cell-action--download";
				downloadButton.appendChild(this.#createDownloadIcon());
				downloadButton.setAttribute("aria-label", t("chat.capture.download"));
				downloadButton.title = t("chat.capture.download");
				downloadButton.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					const imageSrc = cell.querySelector(".screenshot-cell-image")?.src;
					if (!imageSrc) return;
					const link = document.createElement("a");
					link.href = imageSrc;
					link.download = `capture-${capture.captureId}.png`;
					document.body.append(link);
					link.click();
					link.remove();
				});

				const chatButton = document.createElement("button");
				chatButton.type = "button";
				chatButton.className = "screenshot-cell-action screenshot-cell-action--chat";
				const sendIcon = createSendIcon();
				sendIcon.classList.add("screenshot-cell-action-icon");
				chatButton.appendChild(sendIcon);
				chatButton.setAttribute("aria-label", t("screenshots.addToChat"));
				chatButton.title = t("screenshots.addToChat");
				chatButton.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					const image = cell.querySelector(".screenshot-cell-image")?.src ?? "";
					this.#addToChat(capture.captureId, image);
				});

				actions.append(removeButton, downloadButton, chatButton);
				cell.appendChild(actions);
			}

			this.#elements.grid.appendChild(cell);
			cells.push({ cell, capture: items[i] });
		}

		// Render thumbnails concurrently after all cells exist.
		await Promise.all(
			cells.map(({ cell, capture }) => this.#renderCell(cell, capture, renderId))
		);

		if (renderId !== this.#renderId) return;
	}

	async #renderCell(cell, capture, renderId) {
		if (!capture) return;

		const playerFrame = this.#getPlayerFrame();
		const player = playerFrame?.contentWindow?.easyrpgPlayer;
		if (!player) {
			this.#showCellFallback(cell, capture);
			return;
		}

		try {
			const pngBase64 = await renderCaptureToPng(player, capture.captureId, this.#gameId);
			if (renderId !== this.#renderId || !cell.isConnected) return;

			if (!pngBase64) {
				this.#showCellFallback(cell, capture);
				return;
			}

			const img = document.createElement("img");
			img.className = "screenshot-cell-image";
			img.src = `data:image/png;base64,${pngBase64}`;
			img.alt = t("screenshots.alt");
			img.loading = "lazy";

			const link = cell.querySelector(".screenshot-cell-link");
			cell.querySelector(".screenshot-cell-placeholder")?.remove();
			cell.insertBefore(img, link);
		} catch (error) {
			if (renderId !== this.#renderId || !cell.isConnected) return;
			console.warn(`Could not render capture ${capture.captureId}:`, error);
			this.#showCellFallback(cell, capture);
		}
	}

	#showCellFallback(cell, capture) {
		const placeholder = cell.querySelector(".screenshot-cell-placeholder");
		if (placeholder) {
			placeholder.textContent = `[${capture.captureId}]`;
		}
	}

	// Holding Shift on desktop skips the confirmation popup.
	#requestRemove(captureId, skipConfirm, imageSrc = "") {
		if (skipConfirm || !this.#elements.confirmDialog) {
			this.#removeCapture(captureId);
			return;
		}
		const image = this.#elements.confirmImage;
		if (image) {
			if (imageSrc) {
				image.src = imageSrc;
				image.hidden = false;
			} else {
				image.removeAttribute("src");
				image.hidden = true;
			}
		}
		this.#pendingDeleteId = captureId;
		this.#elements.confirmDialog.showModal();
	}

	#confirmDelete() {
		const captureId = this.#pendingDeleteId;
		this.#cancelDelete();
		if (captureId) {
			this.#removeCapture(captureId);
		}
	}

	#cancelDelete() {
		this.#pendingDeleteId = null;
		if (this.#elements.confirmDialog?.open) {
			this.#elements.confirmDialog.close();
		}
	}

	async #removeCapture(captureId) {
		try {
			await deleteCapture(captureId, this.#gameId);
			this.#captures = this.#captures.filter(
				(capture) => capture.captureId !== captureId
			);
			await this.#renderPage();
		} catch (error) {
			console.error("Failed to remove capture:", error);
		}
	}

	#addToChat(captureId, imageSrc = "") {
		if (typeof this.#onAddToChat === "function") {
			this.#onAddToChat(captureId, imageSrc);
		} else {
			const chatInput = document.getElementById("chat-input");
			if (chatInput) {
				chatInput.value = `[${captureId}]`;
				chatInput.focus();
			}
		}
		this.close();
	}

	#createTrashIcon() {
		return this.#createActionIcon("M5 7h14M10 7V4.5h4V7m-7.5 0 1 12.5h9l1-12.5");
	}

	#createDownloadIcon() {
		return this.#createActionIcon("M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14");
	}

	#createActionIcon(pathData) {
		const svgNs = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(svgNs, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("aria-hidden", "true");
		svg.classList.add("screenshot-cell-action-icon");
		const path = document.createElementNS(svgNs, "path");
		path.setAttribute("d", pathData);
		svg.appendChild(path);
		return svg;
	}

	#prevPage() {
		if (this.#pageIndex > 0) {
			this.#pageIndex--;
			this.#renderPage();
		}
	}

	#nextPage() {
		if (this.#pageIndex < this.#totalPages() - 1) {
			this.#pageIndex++;
			this.#renderPage();
		}
	}
}