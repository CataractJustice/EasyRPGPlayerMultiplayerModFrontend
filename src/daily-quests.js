import { getApiBaseUrl } from "./config.js";
import { t, onLanguageChange } from "./i18n.js";
import { getMapNameByGameIdAndMapId } from "./map-names.js";
import { getGameName } from "./url.js";

const dialog = document.getElementById("quests-dialog");
const openButton = document.getElementById("quests-open");
const closeButton = document.getElementById("quests-close");
const refreshButton = document.getElementById("quests-refresh");
const errorElement = document.getElementById("quests-error");

let refreshTimer = null;
let requestInProgress = false;
let latestData = null;

function locationText(location, name) {
	if (!location) return t("quests.noLocations");
	const label = name ? `: ${name}` : "";
	return `${location.gameId} — ${t("quests.mapNumber", { mapId: location.mapId })}${label}`;
}

async function getLocationName(location) {
	if (!location) return null;
	return getMapNameByGameIdAndMapId(location.gameId, location.mapId);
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
	const explorationTarget = document.getElementById("quests-exploration-target");
	if (exploration.nextLocation) {
		const name = await getLocationName(exploration.nextLocation);
		explorationTarget.textContent = t("quests.exploration.next", {
			location: locationText(exploration.nextLocation, name)
		});
	} else {
		explorationTarget.textContent = t("quests.noLocations");
	}

	const dailyLocation = data.dailyLocation;
	const targetName = await getLocationName(dailyLocation.location);
	document.getElementById("quests-location-target").textContent = t("quests.location.target", {
		location: locationText(dailyLocation.location, targetName)
	});
	document.getElementById("quests-location-peak").textContent = t("quests.location.peak", {
		count: dailyLocation.maxPlayers
	});
	document.getElementById("quests-location-paid").hidden = !dailyLocation.paid;
	document.getElementById("quests-location-reward").textContent =
		dailyLocation.reward === null
			? ""
			: t("quests.location.reward", {
				score: dailyLocation.reward,
				scoreName: data.scoreName
			});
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
	if (!refreshTimer) refreshTimer = window.setInterval(loadQuests, 30_000);
}

function closeQuests() {
	if (dialog.open) dialog.close();
	window.clearInterval(refreshTimer);
	refreshTimer = null;
}

export function setupDailyQuests() {
	if (!dialog || !openButton || !closeButton || !refreshButton) return;
	openButton.addEventListener("click", openQuests);
	closeButton.addEventListener("click", closeQuests);
	refreshButton.addEventListener("click", loadQuests);
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog) closeQuests();
	});
	dialog.addEventListener("close", () => {
		window.clearInterval(refreshTimer);
		refreshTimer = null;
	});
	window.addEventListener("message", (event) => {
		if (event.source === window.parent && event.origin === window.location.origin &&
			event.data?.type === "open-daily-quests") {
			openQuests();
		}
	});
	onLanguageChange(() => {
		if (dialog.open && latestData) renderQuestState(latestData);
	});
}
