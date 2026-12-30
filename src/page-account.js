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

const EDIT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34z"/></svg>';

function setupUsernameEdit({ username, errorEl }) {
	const title = document.getElementById("profile-title");
	const dialog = document.getElementById("username-confirm-dialog");
	const dialogMessage = document.getElementById("username-confirm-message");
	const dialogNotice = document.getElementById("username-confirm-notice");
	const dialogOk = document.getElementById("username-confirm-ok");
	const dialogCancel = document.getElementById("username-confirm-cancel");
	if (!title || !dialog) return;

	let current = username || "";

	const errorP = document.createElement("p");
	errorP.className = "form-error";
	errorP.role = "alert";
	errorP.style.margin = "var(--space-xs) 0 0";
	errorP.style.fontSize = "var(--font-size-sm)";
	errorP.style.color = "var(--color-error, #d9534f)";

	const input = document.createElement("input");
	input.type = "text";
	input.className = "form-input";
	input.value = current;
	input.hidden = true;

	const changeBtn = document.createElement("button");
		changeBtn.type = "button";
		changeBtn.className = "btn btn--primary btn--sm";
		changeBtn.textContent = t("account.btn.change");
		changeBtn.hidden = true;

		const cancelBtn = document.createElement("button");
		cancelBtn.type = "button";
		cancelBtn.className = "btn btn--secondary btn--sm";
		cancelBtn.textContent = t("login.cancel");
		cancelBtn.hidden = true;

	const actions = document.createElement("span");
	actions.className = "profile-username-edit";
	actions.append(input, changeBtn, cancelBtn);

	const pencil = document.createElement("button");
	pencil.type = "button";
	pencil.className = "pencil";
	pencil.title = t("account.changeLogin");
	pencil.innerHTML = EDIT_SVG;

	function openEdit() {
		title.hidden = true;
		pencil.hidden = true;
		input.value = current;
		input.hidden = false;
		input.focus();
		input.select();
		changeBtn.hidden = false;
		cancelBtn.hidden = false;
		actions.hidden = false;
		errorP.textContent = "";
	}

	function closeEdit() {
		title.hidden = false;
		pencil.hidden = false;
		input.hidden = true;
		changeBtn.hidden = true;
		cancelBtn.hidden = true;
		actions.hidden = true;
		errorP.textContent = "";
	}

	pencil.addEventListener("click", openEdit);

	cancelBtn.addEventListener("click", closeEdit);

	changeBtn.addEventListener("click", async () => {
		const newName = input.value.trim();
		errorP.textContent = "";
		if (!newName) {
			errorP.textContent = t("account.usernameRequired");
			return;
		}
		if (newName === current) {
			closeEdit();
			return;
		}
		dialogMessage.textContent = t("account.usernameConfirm", { username: newName });
		dialogNotice.textContent = t("account.usernameNotice");
		const commit = async () => {
			dialog.close();
			try {
				const res = await fetch(`${getApiBaseUrl()}/api/account/username`, {
					method: "POST",
					credentials: "include",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ username: newName }),
				});
				const d = await res.json().catch(() => ({}));
				if (!res.ok) {
					errorP.textContent = d.error || t("account.usernameChangeFailed");
					closeEdit();
					return;
				}
				current = newName;
				title.textContent = newName;
				closeEdit();
				window.location.reload();
			} catch (e) {
				errorP.textContent = e.message || t("account.usernameChangeFailed");
				closeEdit();
			}
		};
		dialogOk.onclick = commit;
		dialogCancel.onclick = () => dialog.close();
		dialog.showModal();
	});

	const wrapper = document.createElement("span");
	wrapper.className = "profile-header-username-row";
	const parent = title.parentElement;
	parent.replaceChild(wrapper, title);
	wrapper.append(title, pencil, errorP, actions);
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
			const isOwnProfile = meRes.ok && meRes.data?.authenticated && String(meRes.data.accountId) === String(data.id);
			renderRows([
				{ label: t("account.label.username"), value: data.username },
				{ label: t("account.label.accountType"), value: data.accountType === "registered" ? t("player.type.registered") : t("player.type.guest") },
				{ label: t("account.label.totalPlaytime"), value: formatPlaytime(data.playtimeTotal) },
				{ label: data.scoreName || t("account.score"), value: Number(data.score) || 0, score: true }
			]);

			const friendsLink = document.getElementById("profile-friends-link");
			if (friendsLink) {
				friendsLink.href = isOwnProfile ? "/friends" : `/friends/${encodeURIComponent(data.id)}`;
			}
			loadProfileFriends(data.id);

			if (isOwnProfile && data.accountType !== "guest") {
				setupUsernameEdit({ username: data.username, errorEl });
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
			{ label: t("account.label.username"), value: data.username, editable: true },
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
		if (data.accountType !== "guest") {
			setupUsernameEdit({ username: data.username, errorEl });
		}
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