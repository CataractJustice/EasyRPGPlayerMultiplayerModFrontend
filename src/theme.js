/**
 * Theme toggle controller.
 *
 * Mirrors Yumebooru's approach: persist the choice in localStorage under
 * `site-theme` and toggle the `html.light` class accordingly. Defaults to
 * dark mode. The toggle is theme-aware: sun for light mode (click to switch
 * to light) and moon for dark mode (click to switch to dark), matching the
 * common icon convention used by the reference site.
 */

const STORAGE_KEY = "site-theme";

import { t, onLanguageChange } from "./i18n.js";

export function initTheme() {
	const saved = localStorage.getItem(STORAGE_KEY);
	const prefersLight = saved === "light";

	if (prefersLight) {
		document.documentElement.classList.add("light");
	}

	const button = document.getElementById("theme-toggle");
	if (!button) {
		return;
	}

	const updateLabel = () => {
		const isLight = document.documentElement.classList.contains("light");
		button.setAttribute("aria-pressed", String(isLight));
		button.setAttribute("aria-label", t(isLight ? "theme.switchToDark" : "theme.switchToLight"));
	};

	updateLabel();

	button.addEventListener("click", () => {
		const root = document.documentElement;
		const isLight = root.classList.toggle("light");

		localStorage.setItem(STORAGE_KEY, isLight ? "light" : "dark");
		updateLabel();
	});

	onLanguageChange(updateLabel);
}
