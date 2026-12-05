/**
 * Language selector dropdown.
 *
 * Requires markup like:
 *
 *   <button id="language-toggle" type="button" aria-label="Select language">
 *     <span class="language-icon" aria-hidden="true">🌐</span>
 *   </button>
 *   <div id="language-menu" class="language-menu" hidden role="menu" aria-label="Languages"></div>
 *
 * The menu is populated from i18n.SUPPORTED_LANGUAGES and the active item is
 * highlighted. Choosing a language calls i18n.setLanguage(), which re-applies
 * all translations and persists the choice.
 */

import {
	getLanguage,
	onLanguageChange,
	setLanguage,
	SUPPORTED_LANGUAGES,
	t,
} from "./i18n.js";

export function setupLanguageSelector() {
	const toggle = document.getElementById("language-toggle");
	const menu = document.getElementById("language-menu");

	if (!toggle || !menu) {
		return;
	}

	let activeItem = null;

	function renderMenu() {
		const current = getLanguage();

		if (activeItem) {
			activeItem.removeAttribute("aria-checked");
			activeItem.classList.remove("language-menu-item--active");
			activeItem = null;
		}

		menu.replaceChildren();

		for (const [code, name] of Object.entries(SUPPORTED_LANGUAGES)) {
			const item = document.createElement("button");
			item.type = "button";
			item.role = "menuitem";
			item.className = "language-menu-item";
			item.dataset.lang = code;
			item.textContent = name;
			item.setAttribute("aria-checked", String(code === current));

			if (code === current) {
				item.classList.add("language-menu-item--active");
				activeItem = item;
			}

			item.addEventListener("click", () => {
				setLanguage(code);
				closeMenu();
			});

			menu.appendChild(item);
		}
	}

	function openMenu() {
		menu.classList.add("language-menu--open");
		menu.hidden = false;
		toggle.setAttribute("aria-expanded", "true");
	}

	function closeMenu() {
		menu.classList.remove("language-menu--open");
		menu.hidden = true;
		toggle.setAttribute("aria-expanded", "false");
	}

	toggle.addEventListener("click", (event) => {
		event.stopPropagation();
		menu.hidden ? openMenu() : closeMenu();
	});

	document.addEventListener("click", (event) => {
		if (!menu.contains(event.target) && event.target !== toggle) {
			closeMenu();
		}
	});

	menu.addEventListener("click", closeMenu);

	toggle.setAttribute("aria-label", t("language.select"));
	onLanguageChange(() => {
		toggle.setAttribute("aria-label", t("language.select"));
		renderMenu();
	});

	renderMenu();
}
