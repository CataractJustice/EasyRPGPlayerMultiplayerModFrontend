import { banPlayer } from "./api-bans.js";
import { t } from "./i18n.js";

export class BanDialogController {
	#dialog = null;
	#form = null;
	#targetLabel = null;
	#reasonInput = null;
	#durationSelect = null;
	#ipCheckbox = null;
	#errorElement = null;
	#submitButton = null;
	#onBanned = null;
	#target = null;

	/**
	 * @param {Object} elements
	 * @param {HTMLDialogElement} elements.dialog
	 * @param {HTMLFormElement} elements.form
	 * @param {HTMLElement} elements.targetLabel
	 * @param {HTMLInputElement} elements.reasonInput
	 * @param {HTMLSelectElement} elements.durationSelect
	 * @param {HTMLElement} elements.errorElement
	 * @param {HTMLButtonElement} elements.submitButton
	 * @param {Function} [onBanned]
	 */
	constructor(elements, onBanned = null) {
		this.#dialog = elements.dialog;
		this.#form = elements.form;
		this.#targetLabel = elements.targetLabel;
		this.#reasonInput = elements.reasonInput;
		this.#durationSelect = elements.durationSelect;
		this.#ipCheckbox = elements.ipCheckbox ?? null;
		this.#errorElement = elements.errorElement;
		this.#submitButton = elements.submitButton;
		this.#onBanned = onBanned;

		this.#form?.addEventListener("submit", (event) => this.#onSubmit(event));
		this.#dialog?.addEventListener("click", (event) => {
			if (event.target === this.#dialog) {
				this.close();
			}
		});
	}

	open(target) {
		if (!this.#dialog || !target) {
			return;
		}
		this.#target = target;
		const displayName = target.username || target.accountId || t("player.unknown");
		if (this.#targetLabel) {
			this.#targetLabel.textContent = target.accountId
				? `${displayName} (${target.accountId})`
				: displayName;
		}
		if (this.#reasonInput) {
			this.#reasonInput.value = "";
		}
		if (this.#durationSelect) {
			this.#durationSelect.value = "";
		}
		if (this.#ipCheckbox) {
			this.#ipCheckbox.checked = false;
		}
		if (this.#errorElement) {
			this.#errorElement.textContent = "";
		}
		if (this.#submitButton) {
			this.#submitButton.disabled = false;
		}

		if (typeof this.#dialog.showModal === "function") {
			this.#dialog.showModal();
		} else {
			this.#dialog.setAttribute("open", "");
		}
		this.#reasonInput?.focus();
	}

	close() {
		if (!this.#dialog) {
			return;
		}
		this.#target = null;
		if (typeof this.#dialog.close === "function" && this.#dialog.open) {
			this.#dialog.close();
		} else {
			this.#dialog.removeAttribute("open");
		}
	}

	async #onSubmit(event) {
		event.preventDefault();
		if (!this.#target) {
			return;
		}

		if (this.#errorElement) {
			this.#errorElement.textContent = "";
		}
		if (this.#submitButton) {
			this.#submitButton.disabled = true;
		}

		const reason = this.#reasonInput?.value?.trim() || null;
		const durationMs = this.#durationSelect?.value ? Number(this.#durationSelect.value) : 0;
		const expiresAt = durationMs > 0 ? Date.now() + durationMs : null;

		try {
			await banPlayer({
				accountId: this.#target.accountId ?? null,
				connectionId: this.#target.connectionId ?? null,
				username: this.#target.username ?? null,
				game: this.#target.game ?? null,
				reason,
				expiresAt,
				banIp: this.#ipCheckbox?.checked ?? false
			});
			const bannedTarget = this.#target;
			this.close();
			this.#onBanned?.(bannedTarget);
		} catch (error) {
			if (this.#errorElement) {
				this.#errorElement.textContent = error?.message || t("ban.error.failed");
			}
			if (this.#submitButton) {
				this.#submitButton.disabled = false;
			}
		}
	}
}
