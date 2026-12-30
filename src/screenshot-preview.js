import { downloadBlob, uploadCapturedFrame } from "./game-actions.js";
import { t } from "./i18n.js";

/**
 * Controller for the screenshot preview modal opened by the screenshot button.
 *
 * Displays a PNG preview of the captured game canvas and lets the player
 * either save the PNG to their computer or upload the frame capture and
 * attach it to the chat input.
 */
export class ScreenshotPreviewController {
	#elements = {};
	#onSendToChat = null;
	#currentCapture = null;
	#previewUrl = null;
	#busy = false;

	/**
	 * @param {Object} elements - DOM element references.
	 * @param {HTMLElement} elements.modal
	 * @param {HTMLImageElement} elements.image
	 * @param {HTMLElement} elements.error
	 * @param {HTMLButtonElement} elements.save
	 * @param {HTMLButtonElement} elements.send
	 * @param {HTMLButtonElement} elements.close
	 * @param {Function} onSendToChat - Called with (captureId, previewUrl) when ready to attach.
	 */
	constructor(elements, onSendToChat) {
		this.#elements = elements;
		this.#onSendToChat = onSendToChat;

		this.#elements.close?.addEventListener("click", () => this.close());
		this.#elements.save?.addEventListener("click", () => this.#saveToComputer());
		this.#elements.send?.addEventListener("click", () => this.#sendInChat());

		this.#elements.modal?.addEventListener("click", (event) => {
			if (event.target === this.#elements.modal) {
				this.close();
			}
		});

		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape" && this.#elements.modal && !this.#elements.modal.hidden) {
				this.close();
			}
		});
	}

	/**
	 * Open the preview modal with a newly captured screenshot.
	 *
	 * @param {{ blob: Blob, filename: string, rawBuffer: Uint8Array|null, gameId: string }} capture
	 */
	open(capture) {
		if (!capture?.blob || !this.#elements.modal) {
			return;
		}
		this.#clearState();

		this.#currentCapture = capture;
		this.#previewUrl = URL.createObjectURL(capture.blob);

		if (this.#elements.image) {
			this.#elements.image.src = this.#previewUrl;
			this.#elements.image.alt = t("screenshot.preview.alt");
		}
		this.#setError("");
		this.#setBusy(false);
		this.#elements.modal.hidden = false;
	}

	close() {
		if (this.#busy) {
			return;
		}
		if (this.#elements.modal) {
			this.#elements.modal.hidden = true;
		}
		this.#clearState();
	}

	#clearState() {
		if (this.#previewUrl) {
			URL.revokeObjectURL(this.#previewUrl);
			this.#previewUrl = null;
		}
		if (this.#elements.image) {
			this.#elements.image.removeAttribute("src");
		}
		this.#currentCapture = null;
		this.#setError("");
		this.#setBusy(false);
	}

	#setError(message) {
		const errorEl = this.#elements.error;
		if (!errorEl) return;
		errorEl.textContent = message;
		errorEl.hidden = !message;
	}

	#setBusy(busy) {
		this.#busy = busy;
		if (this.#elements.save) {
			this.#elements.save.disabled = busy;
		}
		if (this.#elements.send) {
			this.#elements.send.disabled = busy || !this.#currentCapture?.rawBuffer;
			this.#elements.send.textContent = busy
				? t("screenshot.preview.uploading")
				: t("screenshot.preview.send");
		}
		if (this.#elements.close) {
			this.#elements.close.disabled = busy;
		}
	}

	#saveToComputer() {
		if (!this.#currentCapture || this.#busy) {
			return;
		}
		downloadBlob(this.#currentCapture.blob, this.#currentCapture.filename);
		this.close();
	}

	async #sendInChat() {
		if (!this.#currentCapture || this.#busy) {
			return;
		}
		const { blob, rawBuffer, gameId } = this.#currentCapture;
		if (!rawBuffer) {
			this.#setError(t("error.screenshotNotCreated"));
			return;
		}

		this.#setError("");
		this.#setBusy(true);
		try {
			const captureId = await uploadCapturedFrame(rawBuffer, gameId);
			const attachmentUrl = URL.createObjectURL(blob);
			this.#busy = false;
			this.close();
			this.#onSendToChat?.(captureId, attachmentUrl);
		} catch (error) {
			console.error("Could not prepare screenshot for chat:", error);
			this.#setBusy(false);
			this.#setError(error instanceof Error ? error.message : t("screenshot.preview.uploadError"));
		}
	}
}
