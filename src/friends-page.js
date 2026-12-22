import { getApiBaseUrl } from "./config.js";
import { initI18n, t } from "./i18n.js";
import { setupLanguageSelector } from "./language-selector.js";
import { initTheme } from "./theme.js";
import { getFriends, getPublicFriends, removeFriend, respondFriendRequest, sendFriendRequest } from "./api-players.js";
import { getMutes, removeMute } from "./api-mutes.js";
import { searchUsersByName } from "./api-users.js";

const listEl = document.getElementById("friends-page-list");
const errorEl = document.getElementById("friends-error");
const searchEl = document.getElementById("friends-search");
const tabsEl = document.getElementById("friends-page-tabs");
const currentMode = { value: "friends" };
const state = {
	accountId: null,
	isOwner: false,
	friends: [],
	incoming: [],
	outgoing: [],
	muted: [],
	searchResults: [],
	searchText: "",
	searchLoading: false,
};

function getTargetId() {
	const parts = window.location.pathname.replace(/\/+$/, "").split("/");
	return parts.length > 2 ? decodeURIComponent(parts[2]) : null;
}

async function fetchJson(url) {
	const response = await fetch(url, { credentials: "include", headers: { Accept: "application/json" } });
	const data = await response.json().catch(() => ({}));
	if (!response.ok) throw new Error(data?.error || `Server returned ${response.status}`);
	return data;
}

function setError(message = "") {
	errorEl.textContent = message;
}

function addHeader(text) {
	const header = document.createElement("h2");
	header.className = "friends-section-heading";
	header.textContent = text;
	listEl.append(header);
}

function addEmpty(text) {
	const empty = document.createElement("p");
	empty.className = "friends-empty";
	empty.textContent = text;
	listEl.append(empty);
}

function makeAction(label, className, action) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = `btn btn--secondary btn--sm ${className || ""}`.trim();
	button.textContent = label;
	button.addEventListener("click", async () => {
		button.disabled = true;
		setError();
		try {
			await action();
		} catch (error) {
			setError(error.message || t("friends.actionFailed"));
			button.disabled = false;
		}
	});
	return button;
}

function addEntry(entry, actions = []) {
	const row = document.createElement("div");
	row.className = "player-entry";
	const name = document.createElement("a");
	name.className = "player-entry-name";
	name.href = `/account/${encodeURIComponent(entry.id)}`;
	name.textContent = entry.name || entry.username || t("player.unknown");
	row.append(name);

	if (entry.online) {
		const online = document.createElement("span");
		online.className = "player-badge";
		online.textContent = t("player.online");
		row.append(online);
	}

	if (actions.length) {
		const buttons = document.createElement("span");
		buttons.className = "player-actions";
		buttons.append(...actions);
		row.append(buttons);
	}
	listEl.append(row);
}

function friendActions(entry) {
	if (!state.isOwner) return [];
	const actions = [];
	if (entry.online && entry.gameId) {
		actions.push(makeAction(t("player.teleport"), "", () => {
			const query = new URLSearchParams({ tp: String(entry.id) });
			window.location.assign(`/${encodeURIComponent(entry.gameId)}/?${query}`);
			return Promise.resolve();
		}));
	}
	actions.push(makeAction(t("player.unfriend"), "", async () => {
		await removeFriend(entry.id);
		state.friends = state.friends.filter((friend) => String(friend.id) !== String(entry.id));
		render();
	}));
	return actions;
}

function searchStatus(entry) {
	const id = String(entry.id);
	if (state.friends.some((friend) => String(friend.id) === id)) return "friend";
	if (state.outgoing.some((friend) => String(friend.id) === id)) return "outgoing";
	if (state.incoming.some((friend) => String(friend.id) === id)) return "incoming";
	return "none";
}

function renderFriends() {
	const searching = state.isOwner && state.searchText.length >= 2;
	const matchingFriends = searching
		? state.friends.filter((friend) => String(friend.name || "").toLocaleLowerCase().includes(state.searchText.toLocaleLowerCase()))
		: state.friends;

	addHeader(searching ? t("friends.search.yourFriends") : t("friends.sectionTitle"));
	if (matchingFriends.length) {
		for (const friend of matchingFriends) addEntry(friend, friendActions(friend));
	} else {
		addEmpty(searching ? t("friends.search.noFriends") : t("friends.empty"));
	}

	if (!searching) return;
	if (state.searchLoading) {
		addEmpty(t("friends.searching"));
		return;
	}
	const friendIds = new Set(state.friends.map((friend) => String(friend.id)));
	const results = state.searchResults.filter((user) =>
		String(user.id) !== String(state.accountId) && !friendIds.has(String(user.id))
	);
	addHeader(t("friends.search.otherMatches"));
	if (!results.length) {
		addEmpty(t("friends.search.noMatches"));
		return;
	}

	for (const user of results) {
		const status = searchStatus(user);
		let actions = [];
		if (status === "none") {
			actions = [makeAction(t("player.addFriend"), "", async () => {
				await sendFriendRequest(user.id);
				state.outgoing.push(user);
				render();
			})];
		} else if (status === "outgoing") {
			const pending = makeAction(t("friends.pending"), "", () => Promise.resolve());
			pending.disabled = true;
			actions = [pending];
		} else if (status === "incoming") {
			actions = [
				makeAction(t("player.accept"), "", async () => {
					await respondFriendRequest(user.id, true);
					state.incoming = state.incoming.filter((entry) => String(entry.id) !== String(user.id));
					state.friends.push(user);
					render();
				}),
				makeAction(t("player.decline"), "", async () => {
					await respondFriendRequest(user.id, false);
					state.incoming = state.incoming.filter((entry) => String(entry.id) !== String(user.id));
					render();
				})
			];
		}
		addEntry(user, actions);
	}
}

function render() {
	listEl.replaceChildren();
	const mode = currentMode.value;

	if (mode === "friends") {
		renderFriends();
		return;
	}
	const entries = state[mode] || [];
	const emptyText = mode === "muted" ? t("mute.empty")
		: mode === "incoming" ? t("friends.empty.incoming")
			: t("friends.empty.outgoing");
	if (!entries.length) {
		addEmpty(emptyText);
		return;
	}
	for (const entry of entries) {
		if (mode === "muted") {
			addEntry(entry, state.isOwner ? [makeAction(t("mute.unmute"), "", async () => {
				await removeMute(entry.id);
				state.muted = state.muted.filter((item) => String(item.id) !== String(entry.id));
				render();
			})] : []);
		} else if (mode === "outgoing") {
			addEntry(entry, state.isOwner ? [makeAction(t("player.cancel"), "", async () => {
				await removeFriend(entry.id);
				state.outgoing = state.outgoing.filter((item) => String(item.id) !== String(entry.id));
				render();
			})] : []);
		} else {
			addEntry(entry, state.isOwner ? [
				makeAction(t("player.accept"), "", async () => {
					await respondFriendRequest(entry.id, true);
					state.incoming = state.incoming.filter((item) => String(item.id) !== String(entry.id));
					state.friends.push(entry);
					render();
				}),
				makeAction(t("player.decline"), "", async () => {
					await respondFriendRequest(entry.id, false);
					state.incoming = state.incoming.filter((item) => String(item.id) !== String(entry.id));
					render();
				})
			] : []);
		}
	}
}

function setTabsVisible(visible) {
	tabsEl.hidden = !visible;
	searchEl.disabled = !visible;
	document.getElementById("friends-search-label").hidden = !visible;
}

async function loadPage() {
	await initI18n();
	setupLanguageSelector();
	initTheme();

	const targetId = getTargetId();
	const me = await fetchJson(`${getApiBaseUrl()}/api/auth/me`).catch(() => ({ authenticated: false }));
	const ownId = me.authenticated ? String(me.accountId) : null;
	state.accountId = targetId || ownId;
	state.isOwner = !!ownId && String(state.accountId) === ownId;
	if (!state.accountId) {
		throw new Error(t("account.notSignedIn"));
	}

	const title = document.getElementById("friends-title");
	const owner = document.getElementById("friends-owner");
	const profileLink = document.getElementById("friends-profile-link");
	profileLink.href = `/account/${encodeURIComponent(state.accountId)}`;

	if (state.isOwner) {
		title.textContent = t("friends.yourList");
		const { friends, incoming, outgoing } = await getFriends();
		state.friends = friends;
		state.incoming = incoming;
		state.outgoing = outgoing;
		state.muted = await getMutes();
		owner.textContent = me.username || "";
	} else {
		const { user, friends } = await getPublicFriends(state.accountId);
		title.textContent = t("friends.listFor", { name: user.username || t("player.unknown") });
		state.friends = friends;
		setTabsVisible(false);
		owner.hidden = true;
	}
	render();
}

tabsEl.addEventListener("click", (event) => {
	const button = event.target.closest("[data-mode]");
	if (!button || !state.isOwner) return;
	currentMode.value = button.dataset.mode;
	tabsEl.querySelectorAll("[data-mode]").forEach((tab) => {
		const active = tab === button;
		tab.classList.toggle("active", active);
		tab.setAttribute("aria-selected", String(active));
	});
	render();
});

let searchTimer = null;
let searchRequest = 0;
searchEl.addEventListener("input", () => {
	state.searchText = searchEl.value.trim();
	state.searchResults = [];
	const requestId = ++searchRequest;
	window.clearTimeout(searchTimer);
	if (state.searchText.length < 2) {
		state.searchLoading = false;
		render();
		return;
	}
	state.searchLoading = true;
	render();
	searchTimer = window.setTimeout(async () => {
		setError();
		try {
			const results = await searchUsersByName(state.searchText);
			if (requestId === searchRequest) {
				state.searchResults = results;
				state.searchLoading = false;
				render();
			}
		} catch (error) {
			if (requestId === searchRequest) {
				state.searchLoading = false;
				setError(error.message || t("friends.searchFailed"));
				render();
			}
		}
	}, 250);
});

loadPage().catch((error) => {
	console.error("Failed to load friends page:", error);
	setError(error.message || t("friends.loadFailed"));
});
