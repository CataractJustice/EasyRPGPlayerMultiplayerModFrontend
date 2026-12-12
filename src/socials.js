import { SOCIAL_LINKS } from "./config.js";

const ICON_CACHE = new Map();

export async function loadIcon(icon) {
	if (ICON_CACHE.has(icon)) {
		return ICON_CACHE.get(icon);
	}

	try {
		const response = await fetch(`/socials-icons/${icon}.svg`);
		if (!response.ok) {
			ICON_CACHE.set(icon, null);
			return null;
		}

		const svg = await response.text();
		ICON_CACHE.set(icon, svg);
		return svg;
	} catch {
		ICON_CACHE.set(icon, null);
		return null;
	}
}

export async function renderSocialLinks(container = document.getElementById("footer-socials")) {
	if (!container) return;

	for (const { name, url, icon } of SOCIAL_LINKS) {
		const svg = await loadIcon(icon);
		if (!svg) continue;

		const link = document.createElement("a");
		link.href = url;
		link.target = "_blank";
		link.rel = "noopener noreferrer";
		link.ariaLabel = name;
		link.title = name;
		link.className = "footer-social-link";
		link.innerHTML = svg;
		container.appendChild(link);
	}
}

renderSocialLinks();
