import { getPlayerList } from "./api-players.js";
import { COMMANDS } from "./commands/index.js";
import {
	getChatInputSelection,
	replaceChatInputTextRange,
	replaceChatInputWithTeleportTarget,
	replaceChatInputWithUserMention,
} from "./chat-input.js";
import { t } from "./i18n.js";

function getCurrentToken(value, caret) {
	let start = caret;
	while (start > 0 && !/\s/.test(value[start - 1])) {
		start--;
	}
	let end = caret;
	while (end < value.length && !/\s/.test(value[end])) {
		end++;
	}
	return { start, end, prefix: value.slice(start, caret) };
}

function includeFollowingWhitespace(value, end) {
	while (end < value.length && /\s/.test(value[end])) {
		end++;
	}
	return end;
}

function getAccountTypeLabel(accountType) {
	if (accountType === "registered") {
		return t("player.type.registered");
	}
	if (accountType === "guest") {
		return t("player.type.guest");
	}
	return t("player.type.anonymous");
}

function matchesPrefix(suggestion, prefix) {
	if (!prefix) {
		return true;
	}
	const normalizedPrefix = prefix.toLowerCase();
	return String(suggestion.value).toLowerCase().startsWith(normalizedPrefix) ||
		String(suggestion.label).toLowerCase().startsWith(normalizedPrefix);
}

/**
 * Command and in-game player completion for the chat input.
 */
export class CommandAutocompleteController {
	#input;
	#popup;
	#suggestions = [];
	#activeIndex = 0;
	#requestId = 0;
	#players = [];
	#playersLoadedAt = 0;
	#playersPromise = null;
	#disabled = false;
	#getPlayer;

	constructor(input, popup, getPlayer = () => null) {
		this.#input = input;
		this.#popup = popup;
		this.#getPlayer = getPlayer;
		if (!input || !popup) {
			return;
		}

		input.setAttribute("aria-autocomplete", "list");
		input.setAttribute("aria-controls", popup.id);
		input.setAttribute("aria-expanded", "false");
		input.addEventListener("input", () => void this.#update());
		input.addEventListener("click", () => void this.#update());
		input.addEventListener("keyup", (event) => {
			if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
				void this.#update();
			}
		});
		popup.addEventListener("mousedown", (event) => {
			if (event.target.closest(".command-suggestion")) {
				event.preventDefault();
			}
		});
		popup.addEventListener("click", (event) => {
			const button = event.target.closest(".command-suggestion");
			const index = Number(button?.dataset.index);
			if (Number.isInteger(index)) {
				this.#complete(index);
			}
		});
		popup.addEventListener("mousemove", (event) => {
			const button = event.target.closest(".command-suggestion");
			const index = Number(button?.dataset.index);
			if (Number.isInteger(index)) {
				this.#setActiveIndex(index);
			}
		});
	}

	setDisabled(disabled) {
		this.#disabled = !!disabled;
		if (this.#disabled) {
			this.close();
		}
	}

	close() {
		if (!this.#popup) {
			return;
		}
		this.#requestId++;
		this.#suggestions = [];
		this.#activeIndex = 0;
		this.#popup.hidden = true;
		this.#popup.replaceChildren();
		this.#input.setAttribute("aria-expanded", "false");
	}

	handleInputKeyDown(event) {
		if (this.#popup?.hidden || this.#suggestions.length === 0) {
			return false;
		}
		if (
			(event.key === "Tab" || event.key === "Enter") &&
			!event.isComposing &&
			!event.shiftKey &&
			!event.ctrlKey &&
			!event.altKey &&
			!event.metaKey
		) {
			event.preventDefault();
			this.#complete(this.#activeIndex);
			return true;
		}
		if ((event.key === "ArrowDown" || event.key === "ArrowUp") &&
			!event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
			event.preventDefault();
			const direction = event.key === "ArrowDown" ? 1 : -1;
			this.#setActiveIndex((this.#activeIndex + direction + this.#suggestions.length) % this.#suggestions.length);
			return true;
		}
		if (event.key === "Escape") {
			event.preventDefault();
			this.close();
			return true;
		}
		return false;
	}

	async #getPlayers() {
		if (Date.now() - this.#playersLoadedAt < 3000) {
			return this.#players;
		}
		if (!this.#playersPromise) {
			this.#playersPromise = getPlayerList("game").then((players) => {
				this.#players = players;
				this.#playersLoadedAt = Date.now();
				return players;
			}).finally(() => {
				this.#playersPromise = null;
			});
		}
		return this.#playersPromise;
	}

	async #update() {
		const selection = getChatInputSelection(this.#input);
		if (this.#disabled || !this.#popup || !selection || selection.start !== selection.end) {
			this.close();
			return;
		}

		const requestId = ++this.#requestId;
		const value = this.#input.value;
		const caret = selection.start;
		if (!value.startsWith("/")) {
			this.close();
			return;
		}

		const token = getCurrentToken(value, caret);
		let suggestions = [];
		if (token.start === 0) {
			const prefix = token.prefix.slice(1).toLowerCase();
			const tokenEnd = value.search(/\s/) < 0 ? value.length : value.search(/\s/);
			suggestions = COMMANDS
				.filter((command) => command.name.startsWith(prefix))
				.map((command) => ({
					label: `/${command.name}`,
					detail: command.description,
					insert: `/${command.name} `,
					start: 0,
					end: includeFollowingWhitespace(value, tokenEnd),
				}));
		} else {
			const separator = value.search(/\s/);
			if (separator < 0) {
				this.close();
				return;
			}
			const commandName = value.slice(0, separator).slice(1).toLowerCase();
			const command = COMMANDS.find((entry) => entry.name === commandName);
			const beforeCurrentToken = value.slice(separator + 1, token.start).trim();
			const argumentIndex = beforeCurrentToken ? beforeCurrentToken.split(/\s+/).length : 0;
			const provider = command?.autocomplete?.[argumentIndex];
			if (!provider) {
				this.close();
				return;
			}

			try {
				const args = beforeCurrentToken ? beforeCurrentToken.split(/\s+/) : [];
				const candidates = typeof provider === "function"
					? await provider({
						prefix: token.prefix,
						args,
						commands: COMMANDS,
						getPlayers: () => this.#getPlayers(),
						getPlayer: this.#getPlayer,
					})
					: provider;
				if (requestId !== this.#requestId) {
					return;
				}
				suggestions = candidates
					.map((candidate) => {
						const option = typeof candidate === "string"
							? { value: candidate, label: candidate }
							: candidate;
						return {
							...option,
							insert: `${option.value} `,
							start: token.start,
							end: includeFollowingWhitespace(value, token.end),
						};
					})
					.filter((suggestion) => matchesPrefix(suggestion, token.prefix));
			} catch {
				if (requestId === this.#requestId) {
					this.#renderMessage("Could not load suggestions.");
				}
				return;
			}
		}

		if (requestId === this.#requestId) {
			this.#render(suggestions);
		}
	}

	#renderMessage(message) {
		const option = document.createElement("div");
		option.className = "command-suggestions-empty";
		option.textContent = message;
		this.#popup.replaceChildren(option);
		this.#suggestions = [];
		this.#popup.hidden = false;
		this.#input.setAttribute("aria-expanded", "true");
	}

	#render(suggestions) {
		this.#suggestions = suggestions;
		this.#activeIndex = 0;
		this.#popup.replaceChildren();
		if (suggestions.length === 0) {
			this.close();
			return;
		}

		suggestions.forEach((suggestion, index) => {
			const button = document.createElement("button");
			button.type = "button";
			button.className = `command-suggestion${index === 0 ? " is-active" : ""}`;
			button.dataset.index = String(index);
			button.setAttribute("role", "option");
			button.setAttribute("aria-selected", String(index === 0));
			const label = document.createElement("span");
			label.className = "command-suggestion-label";
			label.textContent = suggestion.label;
			button.append(label);
			if (suggestion.user) {
				const type = document.createElement("span");
				type.className = "command-suggestion-type";
				type.textContent = getAccountTypeLabel(suggestion.user.accountType);
				button.append(type);
			}
			if (suggestion.detail) {
				const detail = document.createElement("span");
				detail.className = "command-suggestion-detail";
				detail.textContent = suggestion.detail;
				button.append(detail);
			}
			this.#popup.append(button);
		});
		this.#popup.hidden = false;
		this.#input.setAttribute("aria-expanded", "true");
	}

	#setActiveIndex(index) {
		this.#activeIndex = index;
		for (const [itemIndex, button] of this.#popup.querySelectorAll(".command-suggestion").entries()) {
			const active = itemIndex === index;
			button.classList.toggle("is-active", active);
			button.setAttribute("aria-selected", String(active));
		}
	}

	#complete(index) {
		const suggestion = this.#suggestions[index];
		if (!suggestion) {
			return;
		}
		this.#input.focus();
		if (suggestion.pathTarget) {
			replaceChatInputWithTeleportTarget(
				this.#input,
				suggestion.start,
				suggestion.end,
				suggestion.pathTarget,
			);
		} else if (suggestion.user) {
			replaceChatInputWithUserMention(
				this.#input,
				suggestion.start,
				suggestion.end,
				{
					...suggestion.user,
					accountType: suggestion.user.accountType ?? "anonymous",
				},
				getAccountTypeLabel(suggestion.user.accountType),
			);
		} else {
			replaceChatInputTextRange(this.#input, suggestion.start, suggestion.end, suggestion.insert);
		}
		this.close();
	}
}
