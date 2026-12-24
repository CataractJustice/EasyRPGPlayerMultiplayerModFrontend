import { getApiBaseUrl } from "./config.js";
import { t, onLanguageChange } from "./i18n.js";
import { getMapLocationByGameIdAndMapId } from "./map-names.js";
import { getGameName } from "./url.js";
import { loadItem, saveItem, removeItem } from "./storage.js";

const dialog = document.getElementById("quests-dialog");
const openButton = document.getElementById("quests-open");
const closeButton = document.getElementById("quests-close");
const refreshButton = document.getElementById("quests-refresh");
const errorElement = document.getElementById("quests-error");
const navigationElement = document.getElementById("quest-navigation");
const navigationTitle = document.getElementById("quest-navigation-title");
const navigationCurrent = document.getElementById("quest-navigation-current");
const navigationTargetLabel = document.getElementById("quest-navigation-target-label");
const navigationTarget = document.getElementById("quest-navigation-target");
const navigationDetails = document.getElementById("quest-navigation-details");
const explorationNavigateButton = document.getElementById("quests-exploration-navigate");
const locationNavigateButton = document.getElementById("quests-location-navigate");
const navigationStopButton = document.getElementById("quest-navigation-stop");

let refreshTimer = null;
let requestInProgress = false;
let latestData = null;
let activeNavigation = null;
let currentMap = null;
let navigationRenderVersion = 0;

function locationText(location, name) {
	if (!location) return t("quests.noLocations");
	const label = name ? `: ${name}` : "";
	return `${location.gameId} — ${t("quests.mapNumber", { mapId: location.mapId })}${label}`;
}

async function getLocationDetails(location) {
	if (!location) return null;
	return getMapLocationByGameIdAndMapId(location.gameId, location.mapId);
}

function wikiUrl(location) {
	if (typeof location?.wiki !== "string") return null;
	try {
		const url = new URL(location.wiki);
		return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
	} catch {
		return null;
	}
}

function setLocationLink(element, location, metadata, label = null) {
	element.textContent = location
		? label ?? locationText(location, metadata?.name)
		: t("quests.noLocations");
	const href = wikiUrl(metadata);
	if (href && location) {
		element.href = href;
		element.target = "_blank";
		element.rel = "noopener noreferrer";
		element.title = t("chat.map.wiki.title", {
			name: metadata.name || t("quests.mapNumber", { mapId: location.mapId })
		});
	} else {
		element.removeAttribute("href");
		element.removeAttribute("target");
		element.removeAttribute("rel");
		element.removeAttribute("title");
	}
}

function mapImageUrl(gameId, mapId) {
	if (!gameId || mapId === null || mapId === undefined || mapId === "") return null;
	const n = Number(mapId);
	if (!Number.isFinite(n)) return null;
	return `/games/${encodeURIComponent(gameId)}/MapRenders/Map${String(n).padStart(4, "0")}.png`;
}

async function renderMapImage(container, gameId, location) {
	container.replaceChildren();
	if (!container || !location) return;
	const url = mapImageUrl(gameId, location.mapId);
	if (!url) return;
	let exists = false;
	try {
		const response = await fetch(url, { method: "HEAD" });
		exists = response.ok;
	} catch {
		exists = false;
	}
	if (!exists) return;

	const button = document.createElement("button");
	button.type = "button";
	button.className = "btn btn--secondary";
	button.textContent = t("quests.showMap");
	button.setAttribute("aria-expanded", "false");

	const content = document.createElement("div");
	content.className = "message-spoiler-content";
	content.hidden = true;

	container.append(button, content);

	button.addEventListener("click", () => {
		if (content.hidden) {
			const img = document.createElement("img");
			img.src = url;
			img.alt = "";
			img.style.maxWidth = "100%";
			img.style.height = "auto";
			img.style.display = "block";
			content.replaceChildren(img);
			content.hidden = false;
			button.setAttribute("aria-expanded", "true");
			button.textContent = t("quests.hideMap");
		} else {
			content.hidden = true;
			button.setAttribute("aria-expanded", "false");
			button.textContent = t("quests.showMap");
		}
	});
}
function updateNavigateButtons() {
	for (const [button, quest] of [
		[explorationNavigateButton, "exploration"],
		[locationNavigateButton, "location"],
	]) {
		const isActive = activeNavigation === quest;
		button.textContent = t(isActive ? "quests.stopNavigation" : "quests.navigate");
		button.setAttribute("aria-pressed", String(isActive));
	}
}

async function renderQuestNavigation() {
	if (!navigationElement || !activeNavigation || !latestData) {
		if (navigationElement) navigationElement.hidden = true;
		navigationRenderVersion++;
		return;
	}

	const renderVersion = ++navigationRenderVersion;
	const isExploration = activeNavigation === "exploration";
	const target = isExploration
		? latestData.exploration.nextLocation
		: latestData.dailyLocation.location;
	const current = currentMap;
	const [targetMetadata, currentMetadata] = await Promise.all([
		getLocationDetails(target),
		getLocationDetails(current),
	]);
	if (renderVersion !== navigationRenderVersion) return;

	navigationElement.hidden = false;
	navigationTitle.textContent = t(
		isExploration ? "quests.exploration.title" : "quests.location.title"
	);
	navigationTargetLabel.textContent = t("quests.navigation.targetLabel");
	setLocationLink(navigationTarget, target, targetMetadata);
	setLocationLink(
		navigationCurrent,
		current,
		currentMetadata,
		current ? locationText(current, currentMetadata?.name) : t("quests.navigation.currentUnknown")
	);

	if (isExploration) {
		navigationDetails.hidden = false;
		navigationDetails.textContent = t("quests.exploration.visited", {
			count: latestData.exploration.visitedCount
		});
	} else {
		navigationDetails.hidden = false;
		const dailyLocation = latestData.dailyLocation;
		navigationDetails.textContent = t("quests.location.peak", {
			count: dailyLocation.maxPlayers
		});
	}
}

async function renderQuestState(data) {
	latestData = data;
	document.getElementById("quests-date").textContent = t("quests.day", {
		date: new Date(`${data.day}T00:00:00Z`).toLocaleDateString()
	});

	const scoreText = document.getElementById("quests-score");
	scoreText.textContent = data.score === null
		? t("quests.notSignedIn")
		: t("quests.scoreBalance", { scoreName: data.scoreName, score: data.score });
	document.getElementById("quests-login-note").hidden = data.score !== null;

	const exploration = data.exploration;
	document.getElementById("quests-exploration-visited").textContent = t(
		"quests.exploration.visited",
		{ count: exploration.visitedCount }
	);
	const [explorationMetadata, locationMetadata] = await Promise.all([
		getLocationDetails(exploration.nextLocation),
		getLocationDetails(data.dailyLocation.location),
	]);
	setLocationLink(
		document.getElementById("quests-exploration-target"),
		exploration.nextLocation,
		explorationMetadata,
		exploration.nextLocation
			? t("quests.exploration.next", {
				location: locationText(exploration.nextLocation, explorationMetadata?.name)
			})
			: null
	);
	void renderMapImage(
		document.getElementById("quests-exploration-map-image"),
		window.gameId || getGameName(),
		exploration.nextLocation
	);

	const dailyLocation = data.dailyLocation;
	setLocationLink(
		document.getElementById("quests-location-target"),
		dailyLocation.location,
		locationMetadata,
		dailyLocation.location
			? t("quests.location.target", {
				location: locationText(dailyLocation.location, locationMetadata?.name)
			})
			: null
	);
	void renderMapImage(
		document.getElementById("quests-location-map-image"),
		window.gameId || getGameName(),
		dailyLocation.location
	);
	document.getElementById("quests-location-peak").textContent = t("quests.location.peak", {
		count: dailyLocation.maxPlayers
	});
	document.getElementById("quests-location-paid").hidden = !dailyLocation.paid;
	explorationNavigateButton.disabled = !exploration.nextLocation;
	locationNavigateButton.disabled = !dailyLocation.location;
	updateNavigateButtons();
	await renderQuestNavigation();
}

function syncRefreshTimer() {
	if (dialog.open || activeNavigation) {
		if (!refreshTimer) refreshTimer = window.setInterval(loadQuests, 30_000);
		return;
	}
	window.clearInterval(refreshTimer);
	refreshTimer = null;
}

// The navigation picked last time stays on after a page refresh (one per game)
function getNavigationKey() {
	return `quest-navigation:${window.gameId || getGameName() || ""}`;
}

function toggleNavigation(quest) {
	activeNavigation = activeNavigation === quest ? null : quest;
	if (activeNavigation) {
		saveItem(getNavigationKey(), activeNavigation);
	} else {
		removeItem(getNavigationKey());
	}
	updateNavigateButtons();
	void renderQuestNavigation();
	syncRefreshTimer();
}

// Follow map changes in the player even when the quests dialog is closed, so the
// chat header navigation switches to the next destination as soon as the current
// one is reached. Only refresh when a navigation is active, since an active one
// usually already leads to the destination just reached.
async function refreshQuestsIfNavigating() {
	if (!activeNavigation || requestInProgress) return;
	await loadQuests();
}

async function loadQuests() {
	if (requestInProgress) return;
	requestInProgress = true;
	refreshButton.disabled = true;
	errorElement.textContent = "";
	try {
		const gameId = window.gameId || getGameName();
		if (!gameId) {
			throw new Error("Unable to determine the current game");
		}
		const response = await fetch(
			`${getApiBaseUrl()}/api/quests/daily?game=${encodeURIComponent(gameId)}`,
			{
				credentials: "include",
				headers: { Accept: "application/json" }
			}
		);
		const data = await response.json().catch(() => ({}));
		if (!response.ok) {
			throw new Error(data.error || `Server returned ${response.status}`);
		}
		await renderQuestState(data);
	} catch (error) {
		console.error("Failed to load daily quests:", error);
		errorElement.textContent = t("quests.error");
	} finally {
		requestInProgress = false;
		refreshButton.disabled = false;
	}
}

function openQuests() {
	if (!dialog.open) {
		dialog.showModal();
		loadQuests();
	}
	syncRefreshTimer();
}

function closeQuests() {
	if (dialog.open) dialog.close();
	syncRefreshTimer();
}

export function setupDailyQuests() {
	if (!dialog || !openButton || !closeButton || !refreshButton ||
		!explorationNavigateButton || !locationNavigateButton || !navigationStopButton) return;
	openButton.addEventListener("click", openQuests);
	closeButton.addEventListener("click", closeQuests);
	refreshButton.addEventListener("click", loadQuests);
	explorationNavigateButton.addEventListener("click", () => toggleNavigation("exploration"));
	locationNavigateButton.addEventListener("click", () => toggleNavigation("location"));
	navigationStopButton.addEventListener("click", () => toggleNavigation(activeNavigation));
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog) closeQuests();
	});
	dialog.addEventListener("close", () => {
		syncRefreshTimer();
	});
	window.addEventListener("easyrpg:map-change", (event) => {
		currentMap = event.detail?.mapId === null || event.detail?.mapId === undefined
			? null
			: {
				gameId: event.detail.gameId,
				mapId: event.detail.mapId,
			};
		if (activeNavigation) {
			// The map changed in the player: the header navigation must show the
			// new current location and the newly reached destination right away.
			void refreshQuestsIfNavigating();
			return;
		}
		void renderQuestNavigation();
	});
	window.addEventListener("message", (event) => {
		if (event.source === window.parent && event.origin === window.location.origin &&
			event.data?.type === "open-daily-quests") {
			openQuests();
		}
	});
	onLanguageChange(() => {
		if (latestData) renderQuestState(latestData);
	});
	const savedNavigation = loadItem(getNavigationKey());
	if (savedNavigation === "exploration" || savedNavigation === "location") {
		activeNavigation = savedNavigation;
		updateNavigateButtons();
		syncRefreshTimer();
		void loadQuests();
	}
}
