import { getApiBaseUrl } from "./config.js";
import { initI18n, t } from "./i18n.js";
import { setupLanguageSelector } from "./language-selector.js";
import { resolvePfpUrl, deletePfp } from "./api-pfp.js";
import { pickAndEditPfp } from "./pfp-editor.js";
import { invalidateUsernameById } from "./api-users.js";
import { getPublicFriends } from "./api-players.js";

/**
 * Format a number of seconds as a compact human readable duration.
 *
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatPlaytime(totalSeconds) {
	const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);

	if (hours > 0) {
		return t("account.playtime.hours", { hours, minutes });
	}
	if (minutes > 0) {
		return t("account.playtime.minutes", { minutes });
	}
	return t("account.playtime.seconds", { seconds });
}

/**
 * Resolve the account id to display.
 *
 * Priority: `?id=` query parameter, then a `/account/<id>` path segment.
 * Returns null when viewing your own account.
 *
 * @returns {string|null}
 */
function getTargetAccountId() {
	const params = new URLSearchParams(window.location.search);
	const queryId = params.get("id");
	if (queryId) {
		return queryId;
	}

	const segments = window.location.pathname.replace(/\/+$/, "").split("/");
	const last = segments.pop();
	if (last && last !== "account") {
		return decodeURIComponent(last);
	}
	return null;
}

async function fetchJson(url, options) {
	const response = await fetch(url, options);
	const data = await response.json().catch(() => ({}));
	return { ok: response.ok, data };
}

function renderRows(rows) {
	const container = document.getElementById("profile-rows");
	if (!container) return;
	container.replaceChildren();
	for (const row of rows) {
		const rowEl = document.createElement("div");
		rowEl.className = "profile-row";

		const label = document.createElement("span");
		label.className = "profile-label";
		label.textContent = row.label;

		const value = document.createElement("span");
		value.className = "profile-value";
		value.textContent = row.value ?? "—";

		if (row.score) {
			const image = document.createElement("img");
			image.className = "profile-score-icon";
			image.src = "/score.png";
			image.alt = "";
			image.width = 20;
			image.height = 20;
			value.prepend(image, document.createTextNode(" "));
		}

		rowEl.append(label, value);
		container.appendChild(rowEl);
	}
}

function renderExplorationByGame(mapStats) {
	const container = document.getElementById("profile-exploration");
	if (!container) return;
	container.replaceChildren();
	if (!Array.isArray(mapStats) || !mapStats.length) {
		const empty = document.createElement("p");
		empty.className = "profile-empty";
		empty.textContent = t("account.noExploration");
		container.append(empty);
		return;
	}

	for (const game of mapStats) {
		const row = document.createElement("div");
		row.className = "profile-row";
		const label = document.createElement("span");
		label.className = "profile-label";
		label.textContent = game.gameId;
		const value = document.createElement("span");
		value.className = "profile-value";
		value.textContent = t("account.explorationSummary", {
			visited: game.visitedLocations,
			total: game.totalLocations,
			percent: game.explorationPercent
		});
		row.append(label, value);
		container.append(row);
	}
}

function renderPlaytimeByGame(playtimeByGame) {
	const container = document.getElementById("profile-games");
	if (!container) return;
	container.replaceChildren();

	const games = Object.entries(playtimeByGame || {})
		.filter(([, seconds]) => Number(seconds) > 0)
		.sort((a, b) => Number(b[1]) - Number(a[1]));
	if (!games.length) {
		const empty = document.createElement("p");
		empty.className = "profile-empty";
		empty.textContent = t("account.noGamePlaytime");
		container.append(empty);
		return;
	}

	for (const [game, seconds] of games) {
		const row = document.createElement("div");
		row.className = "profile-row";
		const label = document.createElement("span");
		label.className = "profile-label";
		label.textContent = game;
		const value = document.createElement("span");
		value.className = "profile-value";
		value.textContent = formatPlaytime(seconds);
		row.append(label, value);
		container.append(row);
	}
}

async function loadProfileFriends(accountId) {
	const container = document.getElementById("profile-friends");
	const error = document.getElementById("profile-social-error");
	if (!container) return;
	container.replaceChildren();
	if (error) error.textContent = "";

	try {
		const { friends } = await getPublicFriends(accountId);
		if (!friends.length) {
			const empty = document.createElement("p");
			empty.className = "profile-empty";
			empty.textContent = t("friends.empty");
			container.append(empty);
			return;
		}

		for (const friend of friends.slice(0, 5)) {
			const link = document.createElement("a");
			link.className = "profile-friend";
			link.href = `/account/${encodeURIComponent(friend.id)}`;
			link.textContent = friend.name || t("player.unknown");
			container.append(link);
		}

		const count = document.createElement("span");
		count.className = "profile-friend-count";
		count.textContent = t("friends.count", { count: friends.length });
		container.append(count);
	} catch (loadError) {
		console.error("Failed to load profile friends:", loadError);
		if (error) error.textContent = t("friends.loadFailed");
	}
}

function renderAvatar(pfpUrl, username) {
	const img = document.getElementById("profile-avatar-img");
	const placeholder = document.getElementById("profile-avatar-placeholder");
	if (!img || !placeholder) return;

	const resolved = resolvePfpUrl(pfpUrl);
	if (resolved) {
		img.src = resolved;
		img.alt = username ? `${username}` : "";
		img.hidden = false;
		placeholder.hidden = true;
		img.onerror = () => {
			img.hidden = true;
			placeholder.hidden = false;
		};
	} else {
		img.removeAttribute("src");
		img.hidden = true;
		placeholder.hidden = false;
	}
}

function setupPfpControls({ accountId, username, initialPfpUrl, errorEl }) {
	const actions = document.getElementById("profile-pfp-actions");
	const uploadBtn = document.getElementById("profile-pfp-upload");
	const removeBtn = document.getElementById("profile-pfp-remove");
	if (!actions || !uploadBtn || !removeBtn) return;

	actions.hidden = false;
	removeBtn.hidden = !initialPfpUrl;

	uploadBtn.addEventListener("click", () => {
		errorEl.textContent = "";
		pickAndEditPfp({
			onSuccess: (newPfpUrl) => {
				if (accountId) invalidateUsernameById(accountId);
				renderAvatar(newPfpUrl, username);
				removeBtn.hidden = !newPfpUrl;
			},
			onError: (msg) => {
				errorEl.textContent = msg;
			},
		});
	});

	removeBtn.addEventListener("click", async () => {
		errorEl.textContent = "";
		removeBtn.disabled = true;
		try {
			const res = await deletePfp();
			if (!res.ok) {
				errorEl.textContent = res.error || t("pfp.error.removeFailed");
				return;
			}
			if (accountId) invalidateUsernameById(accountId);
			renderAvatar(null, username);
			removeBtn.hidden = true;
		} catch (err) {
			errorEl.textContent = err.message || t("pfp.error.removeFailed");
		} finally {
			removeBtn.disabled = false;
		}
	});
}

/**
 * Render the account page: your own profile at /account, or the public
 * profile of another player at /account/<id>.
 */
export async function initAccountPage() {
	await initI18n();
	setupLanguageSelector();

	const title = document.getElementById("profile-title");
	const errorEl = document.getElementById("profile-error");
	const targetId = getTargetAccountId();

	try {
		if (targetId) {
			// Public profile — never exposes the private guest UUID.
			const [{ ok, data }, meRes] = await Promise.all([
				fetchJson(`${getApiBaseUrl()}/api/users/${encodeURIComponent(targetId)}`),
				fetchJson(`${getApiBaseUrl()}/api/auth/me`, { credentials: "include" }).catch(() => ({ ok: false, data: {} })),
			]);

			if (!ok) {
				title.textContent = t("account.title");
				errorEl.textContent = data.error || t("account.notFound");
				renderAvatar(null, null);
				renderRows([]);
				return;
			}

			title.textContent = data.username || t("account.player");
			renderAvatar(data.pfpUrl, data.username);
			renderPlaytimeByGame(data.playtimeByGame);
			renderExplorationByGame(data.mapStatsByGame);
			renderRows([
				{ label: t("account.label.username"), value: data.username },
				{ label: t("account.label.accountType"), value: data.accountType === "registered" ? t("player.type.registered") : t("player.type.guest") },
				{ label: t("account.label.totalPlaytime"), value: formatPlaytime(data.playtimeTotal) },
				{ label: data.scoreName || t("account.score"), value: Number(data.score) || 0, score: true }
			]);

			const isOwnProfile = meRes.ok && meRes.data?.authenticated && String(meRes.data.accountId) === String(data.id);
			const friendsLink = document.getElementById("profile-friends-link");
			if (friendsLink) {
				friendsLink.href = isOwnProfile ? "/friends" : `/friends/${encodeURIComponent(data.id)}`;
			}
			loadProfileFriends(data.id);

			if (isOwnProfile) {
				setupPfpControls({
					accountId: data.id,
					username: data.username,
					initialPfpUrl: data.pfpUrl,
					errorEl,
				});
			}
			return;
		}

		// Own profile.
		const { ok, data } = await fetchJson(`${getApiBaseUrl()}/api/auth/me`, {
			credentials: "include"
		});

		if (!ok || !data.authenticated) {
			title.textContent = t("account.title");
			errorEl.textContent = t("account.notSignedIn");
			renderAvatar(null, null);
			renderRows([]);
			renderExplorationByGame([]);
			return;
		}

		title.textContent = data.username || t("account.yourAccount");
		renderAvatar(data.pfpUrl, data.username);
		renderPlaytimeByGame(data.playtimeByGame);
		const profileResponse = await fetchJson(`${getApiBaseUrl()}/api/users/${encodeURIComponent(data.accountId)}`);
		if (!profileResponse.ok) {
			throw new Error(profileResponse.data.error || "Failed to load profile statistics");
		}
		renderExplorationByGame(profileResponse.data.mapStatsByGame);
		const friendsLink = document.getElementById("profile-friends-link");
		if (friendsLink) friendsLink.href = "/friends";
		loadProfileFriends(data.accountId);

		const rows = [
			{ label: t("account.label.username"), value: data.username },
			{ label: t("account.label.accountType"), value: data.accountType === "registered" ? t("player.type.registered") : t("player.type.guest") },
			{ label: t("account.label.accountId"), value: data.accountId },
			{ label: t("account.label.totalPlaytime"), value: formatPlaytime(data.playtimeTotal) },
			{ label: profileResponse.data.scoreName || t("account.score"), value: Number(profileResponse.data.score) || 0, score: true }
		];

		// The guest UUID is private and only ever shown to its owner.
		if (data.accountType === "guest" && data.guestUuid) {
			rows.push({ label: t("account.label.guestUuidPrivate"), value: data.guestUuid });
		}

		renderRows(rows);
		setupPfpControls({
			accountId: data.accountId,
			username: data.username,
			initialPfpUrl: data.pfpUrl,
			errorEl,
		});
	} catch (error) {
		console.error("Failed to load account page:", error);
		errorEl.textContent = t("account.loadFailed");
	}
}