import { listSaves, writeSave, deleteSave, downloadSave } from "./save-storage.js";
import { SAVE_SLOTS, readSaveTitle } from "./save-title.js";
import { t, onLanguageChange } from "./i18n.js";

/**
 * The save files window: a list of the game's file slots laid out like the game's own
 * file screen (a window per file with the hero's name, level and HP), each with Download, Upload and Delete. It uses the page's own colors.
 * A save file can also be dropped on a slot to upload it.
 */
export class SaveDialogController {
	#gameId = null;
	#elements;
	#getGameFs;
	#saves = [];
	#confirm = null; // { slot, kind: "replace"|"delete", file?, contents? }
	#uploadSlot = null;
	#busy = false;

	/**
	 * @param {{dialog: HTMLDialogElement, list: HTMLElement, status: HTMLElement, fileInput: HTMLInputElement}} elements
	 * @param {() => object|null} getGameFs - The Emscripten FS of the running game, if it is running
	 */
	constructor(elements, getGameFs) {
		this.#elements = elements;
		this.#getGameFs = getGameFs;

		elements.dialog.addEventListener("click", (event) => {
			if (event.target === elements.dialog) this.close();
		});
		elements.fileInput.addEventListener("change", () => {
			const file = elements.fileInput.files[0];
			elements.fileInput.value = "";
			if (file && this.#uploadSlot) void this.#pickFile(this.#uploadSlot, file);
		});
		onLanguageChange(() => {
			if (elements.dialog.open) this.#render();
		});
	}

	async open(gameId) {
		if (!gameId) return;
		this.#gameId = gameId;
		this.#confirm = null;
		this.#setStatus("");
		if (!this.#elements.dialog.open) this.#elements.dialog.showModal();
		await this.#reload();
	}

	close() {
		if (this.#elements.dialog.open) this.#elements.dialog.close();
	}

	async #reload() {
		try {
			this.#saves = (await listSaves(this.#gameId)).map((save) => ({ ...save, title: save.contents ? readSaveTitle(save.contents) : null }));
		} catch (error) {
			console.error(error);
			this.#saves = [];
			this.#setStatus(t("save.status.failed"));
		}
		this.#render();
	}

	#setStatus(message) {
		this.#elements.status.textContent = message;
	}

	#render() {
		const items = [];
		for (let slot = 1; slot <= SAVE_SLOTS; slot++) {
			items.push(this.#renderSlot(this.#saves[slot - 1] ?? { slot, contents: null, title: null }));
		}
		this.#elements.list.replaceChildren(...items);
	}

	#renderSlot(save) {
		const { slot, contents, title } = save;
		const item = el("li", "save-file");
		if (!contents) item.classList.add("is-empty");

		const info = el("div", "save-file__info");
		info.append(el("div", "save-file__name", t("save.file", { n: slot })));
		if (contents && title) {
			info.append(el("div", "save-file__hero", title.heroName || "\u00a0"));
			const stats = el("div", "save-file__stats");
			stats.append(el("span", null, t("save.level", { level: title.level })), el("span", null, t("save.hp", { hp: title.hp })));
			info.append(stats);
			const when = title.savedAt ?? save.modified;
			if (when) info.append(el("div", "save-file__date", formatDate(when, title.savedAt !== null)));
		} else {
			info.append(el("div", "save-file__note", t(contents ? "save.unreadable" : "save.empty")));
		}


		const actions = el("div", "save-file__actions");
		if (this.#confirm?.slot === slot) {
			actions.append(this.#renderConfirm(this.#confirm));
		} else {
			if (contents) actions.append(button(t("save.download"), "download", () => this.#download(save)));
			actions.append(button(t("save.upload"), "upload", () => this.#chooseFile(slot)));
			if (contents) actions.append(button(t("save.delete"), "delete", () => this.#ask({ slot, kind: "delete" })));
		}

		item.append(info, actions);
		this.#allowDrop(item, slot);
		return item;
	}

	#renderConfirm(confirm) {
		const box = el("div", "save-file__confirm");
		box.setAttribute("role", "group");
		const question = confirm.kind === "delete" ? t("save.confirm.delete", { n: confirm.slot }) : t("save.confirm.replace", { n: confirm.slot, file: confirm.file });
		const yes = button(t(confirm.kind === "delete" ? "save.confirm.yesDelete" : "save.confirm.yesReplace"), confirm.kind === "delete" ? "delete" : "upload", () => void this.#confirmYes());
		yes.classList.add("is-danger");
		box.append(el("span", "save-file__question", question), yes, button(t("save.confirm.cancel"), "cancel", () => this.#ask(null)));
		queueMicrotask(() => yes.focus());
		return box;
	}

	#ask(confirm) {
		this.#confirm = confirm;
		this.#render();
	}

	#allowDrop(item, slot) {
		item.addEventListener("dragover", (event) => {
			if (!event.dataTransfer?.types.includes("Files")) return;
			event.preventDefault();
			item.classList.add("is-drop-target");
		});
		item.addEventListener("dragleave", () => item.classList.remove("is-drop-target"));
		item.addEventListener("drop", (event) => {
			event.preventDefault();
			item.classList.remove("is-drop-target");
			const file = event.dataTransfer?.files[0];
			if (file) void this.#pickFile(slot, file);
		});
	}

	#chooseFile(slot) {
		this.#uploadSlot = slot;
		this.#elements.fileInput.click();
	}

	async #pickFile(slot, file) {
		const contents = new Uint8Array(await file.arrayBuffer());
		if (!/\.lsd$/i.test(file.name) || !readSaveTitle(contents)) {
			this.#setStatus(t("save.status.notSave"));
			return;
		}
		if (this.#saves[slot - 1]?.contents) {
			this.#ask({ slot, kind: "replace", file: file.name, contents });
			return;
		}
		await this.#write(slot, contents);
	}

	async #confirmYes() {
		const confirm = this.#confirm;
		this.#confirm = null;
		if (confirm?.kind === "replace") await this.#write(confirm.slot, confirm.contents);
		else if (confirm?.kind === "delete") await this.#delete(confirm.slot);
	}

	async #write(slot, contents) {
		await this.#change(async () => {
			const inGame = await writeSave(this.#gameId, slot, contents, this.#getGameFs());
			return [t("save.status.uploaded", { n: slot }), inGame];
		});
	}

	async #delete(slot) {
		await this.#change(async () => {
			const inGame = await deleteSave(this.#gameId, slot, this.#getGameFs());
			return [t("save.status.deleted", { n: slot }), inGame];
		});
	}

	/** Runs a change of the files, then shows the files again. */
	async #change(work) {
		if (this.#busy) return;
		this.#busy = true;
		try {
			const [message, inGame] = await work();
			// The running game lists its Save folder once: it sees the change after a reload (or its next save)
			this.#setStatus(inGame ? `${message} ${t("save.status.reload")}` : message);
		} catch (error) {
			console.error(error);
			this.#setStatus(t("save.status.failed"));
		} finally {
			this.#busy = false;
		}
		await this.#reload();
	}

	#download(save) {
		downloadSave(this.#gameId, save.slot, save.contents, save.modified);
		this.#setStatus(t("save.status.downloaded", { n: save.slot }));
	}
}

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className.trim();
	if (text !== undefined) node.textContent = text;
	return node;
}

const ICONS = {
	download: "M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14",
	upload: "M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14",
	delete: "M5 7h14M10 7V4.5h4V7m-7.5 0 1 12.5h9l1-12.5",
	cancel: "M7 7l10 10M17 7 7 17",
};

function button(label, icon, onClick) {
	const node = el("button", "save-file__button");
	node.type = "button";
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("aria-hidden", "true");
	const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
	path.setAttribute("d", ICONS[icon]);
	svg.append(path);
	node.append(svg, el("span", null, label));
	node.addEventListener("click", onClick);
	return node;
}

/** A save's time. The game's own time is the player's local time written as UTC. */
function formatDate(date, gameTime) {
	const options = { dateStyle: "medium", timeStyle: "short" };
	if (gameTime) options.timeZone = "UTC";
	try {
		return new Intl.DateTimeFormat(document.documentElement.lang || undefined, options).format(date);
	} catch {
		return date.toLocaleString();
	}
}
