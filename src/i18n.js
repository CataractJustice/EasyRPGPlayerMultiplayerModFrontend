/**
 * Client-side localisation for the EasyRPG Multiplayer front-end.
 *
 * Translation files live in /locales/<lang>.json and use flat, dot-notation
 * keys. The active language is persisted in localStorage under `site-language`
 * and exposed on the <html> `lang` attribute.
 *
 * Usage:
 *   import { t, initI18n, setLanguage, getLanguage, applyTranslations } from "./i18n.js";
 *
 *   await initI18n();                     // called once per page
 *   const label = t("chat.input.placeholder");           // static lookup
 *   const wiki = t("chat.map.wiki.title", { name });     // {name} replacement
 *
 *   // Markup translation (runs on load and on language change):
 *   <span data-i18n="chat.tab.chat">Chat</span>
 *   <input data-i18n-placeholder="chat.input.placeholder">
 *   <button data-i18n-title="chat.scope.title.local">
 *   applyTranslations();                  // re-translate the whole document
 */

const STORAGE_KEY = "site-language";
const DEFAULT_LANGUAGE = "en";
const LOCALES_URL = "/locales/";

export const SUPPORTED_LANGUAGES = {
	en: "English",
	es: "Español",
	ru: "Русский"
};

let translations = {};
let fallbackTranslations = {};
let currentLanguage = DEFAULT_LANGUAGE;
let listeners = [];

function deepGet(object, path) {
	// Support flat dotted keys (e.g. "accountInfo.copied") as used by the
	// locale JSON files, falling back to nested-object traversal.
	if (Object.prototype.hasOwnProperty.call(object, path)) {
		return object[path];
	}
	let current = object;
	for (const part of path.split(".")) {
		if (!current || typeof current !== "object") {
			return undefined;
		}
		current = current[part];
	}
	return current;
}

async function fetchTranslations(lang) {
	const response = await fetch(`${LOCALES_URL}${lang}.json`, {
		headers: { Accept: "application/json" },
	});

	if (!response.ok) {
		throw new Error(`Failed to load locale "${lang}"`);
	}

	return response.json();
}

/**
 * Initialise localisation: resolve the language (saved preference, browser
 * language, then English), load its translations and apply them to the DOM.
 */
export async function initI18n() {
	const saved = localStorage.getItem(STORAGE_KEY);
	let lang =
		saved && Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, saved)
			? saved
			: null;

	if (!lang) {
		const browser = (navigator.language || "").toLowerCase();
		const primary = browser.split("-")[0];
		lang =
			Object.keys(SUPPORTED_LANGUAGES).find(
				(key) => key === primary || browser.startsWith(key)
			) || DEFAULT_LANGUAGE;
	}

	await setLanguage(lang);
}

/** Load a language file and switch the active language. */
export async function setLanguage(lang) {
	if (!Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, lang)) {
		lang = DEFAULT_LANGUAGE;
	}

	currentLanguage = lang;
	localStorage.setItem(STORAGE_KEY, lang);
	document.documentElement.lang = lang;
	document.documentElement.dir =
		lang === "ar" || lang === "he" ? "rtl" : "ltr";

	try {
		translations = await fetchTranslations(lang);
	} catch (error) {
		console.warn(error);
		translations = {};
	}

	if (lang !== DEFAULT_LANGUAGE) {
		try {
			fallbackTranslations = await fetchTranslations(DEFAULT_LANGUAGE);
		} catch {
			fallbackTranslations = {};
		}
	} else {
		fallbackTranslations = {};
	}

	applyTranslations(document);

	listeners.forEach((listener) => {
		try {
			listener(lang);
		} catch {
			// Listener failures must not break localisation.
		}
	});
}

/** Return the currently active language code. */
export function getLanguage() {
	return currentLanguage;
}

/** Register a callback invoked whenever the language changes. */
export function onLanguageChange(listener) {
	listeners.push(listener);
	return () => {
		listeners = listeners.filter((item) => item !== listener);
	};
}

/**
 * Translate a dot-notation key, falling back to English then the key itself.
 * `values` replaces `{name}` placeholders in the string.
 */
export function t(key, values) {
	let result =
		deepGet(translations, key) ??
		deepGet(fallbackTranslations, key) ??
		key;

	if (typeof result !== "string") {
		result = key;
	}

	if (values && typeof values === "object") {
		result = result.replace(/\{([^{}]+)\}/g, (match, name) => {
			return Object.prototype.hasOwnProperty.call(values, name)
				? String(values[name])
				: match;
		});
	}

	return result;
}

/**
 * Translate all elements carrying `data-i18n*` attributes within `root`.
 *
 *   data-i18n             -> textContent
 *   data-i18n-placeholder -> placeholder
 *   data-i18n-title       -> title
 *   data-i18n-aria-label  -> aria-label
 *   data-i18n-aria-pressed -> aria-pressed
 *   data-i18n-value       -> value
 */
export function applyTranslations(root = document) {
	const elements = root.querySelectorAll(
		"[data-i18n], [data-i18n-placeholder], [data-i18n-title], [data-i18n-aria-label], [data-i18n-aria-pressed], [data-i18n-value]"
	);

	for (const element of elements) {
		const textKey = element.dataset.i18n;
		if (textKey) {
			element.textContent = t(textKey);
		}

		if (element.dataset.i18nPlaceholder) {
			element.placeholder = t(element.dataset.i18nPlaceholder);
		}

		if (element.dataset.i18nTitle) {
			element.title = t(element.dataset.i18nTitle);
		}

		if (element.dataset.i18nAriaLabel) {
			element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
		}

		if (element.dataset.i18nAriaPressed) {
			element.setAttribute("aria-pressed", t(element.dataset.i18nAriaPressed));
		}

		if (element.dataset.i18nValue) {
			element.value = t(element.dataset.i18nValue);
		}
	}

	if (root.dataset && root.dataset.i18n) {
		root.textContent = t(root.dataset.i18n);
	}
}
