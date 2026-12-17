import { getApiBaseUrl } from "./config.js";
import { formatPlaytime } from "./page-account.js";
import { t } from "./i18n.js";

function maskGuestUuid(uuid) {
	if (!uuid) return "****-****-****-****-****";
	return "****-****-****-****-****";
}

function setupGuestUuidField(valueEl, toggleEl) {
	if (toggleEl.dataset.guestUuidReady === "true") {
		return;
	}
	toggleEl.dataset.guestUuidReady = "true";

	let visible = false;

	toggleEl.addEventListener("click", () => {
		visible = !visible;
		const uuid = valueEl.dataset.uuid || "";
		if (visible) {
			valueEl.textContent = uuid;
			valueEl.classList.add("account-info-guest-value--visible");
			toggleEl.textContent = t("accountInfo.hide");
			toggleEl.setAttribute("aria-pressed", "true");
		} else {
			valueEl.textContent = maskGuestUuid(uuid);
			valueEl.classList.remove("account-info-guest-value--visible");
			toggleEl.textContent = t("accountInfo.show");
			toggleEl.setAttribute("aria-pressed", "false");
		}
	});

	valueEl.addEventListener("click", () => {
		if (!visible) return;
		const uuid = valueEl.dataset.uuid || "";
		if (!uuid) return;
		navigator.clipboard.writeText(uuid).then(() => {
			const original = toggleEl.textContent;
			toggleEl.textContent = t("accountInfo.copied");
			setTimeout(() => {
				toggleEl.textContent = visible ? t("accountInfo.hide") : t("accountInfo.show");
			}, 2000);
		}).catch(() => {});
	});
}

export function updateAccountInfoDialog(auth) {
	document.getElementById("account-info-type").textContent = auth.accountType || t("accountInfo.unknown");
	document.getElementById("account-info-id").textContent = auth.accountId || t("accountInfo.unknown");
	document.getElementById("account-info-username").textContent = auth.username || t("accountInfo.unknown");

	const profileLink = document.getElementById("account-info-profile-link");
	if (profileLink) {
		profileLink.href = auth.accountId
			? `/account/${encodeURIComponent(auth.accountId)}`
			: "/account";
		profileLink.target = "_blank"
	}

	loadAccountPlaytime(auth);
	
	const guestRow = document.getElementById("account-info-guest-row");
	const guestUuidEl = document.getElementById("account-info-guest-uuid");
	const guestToggle = document.getElementById("account-info-guest-uuid-toggle");
	const expiresRow = document.getElementById("account-info-expires-row");
	const expiresEl = document.getElementById("account-info-expires");

	if (auth.accountType === "guest" && auth.guestUuid) {
		guestRow.hidden = false;

		guestUuidEl.dataset.uuid = auth.guestUuid;
		guestUuidEl.textContent = maskGuestUuid(auth.guestUuid);
		guestUuidEl.classList.remove("account-info-guest-value--visible");
		guestToggle.textContent = t("accountInfo.show");
		guestToggle.setAttribute("aria-pressed", "false");

		setupGuestUuidField(guestUuidEl, guestToggle);

		if (auth.expiresAt) {
			expiresRow.hidden = false;
			const date = new Date(auth.expiresAt);
			expiresEl.textContent = date.toLocaleString();
		} else {
			expiresRow.hidden = true;
		}
	} else {
		guestRow.hidden = true;
		expiresRow.hidden = true;
	}
}

async function loadAccountPlaytime(auth) {
	const el = document.getElementById("account-info-playtime");
	if (!el) {
		return;
	}
	if (!auth.accountId) {
		el.textContent = t("accountInfo.unknown");
		return;
	}

	try {
		const response = await fetch(
			`${getApiBaseUrl()}/api/users/${encodeURIComponent(auth.accountId)}`
		);
		if (!response.ok) {
			el.textContent = t("accountInfo.unknown");
			return;
		}
		const data = await response.json();
		el.textContent = formatPlaytime(data.playtimeTotal);
	} catch (_) {
		el.textContent = t("accountInfo.unknown");
	}
}