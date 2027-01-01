import { authService } from "./auth-service.js";
import { authSession } from "./auth-session.js";
import { invalidateUsernameById } from "../api-users.js";

import { t } from "../i18n.js";

export class AuthController {
	#elements = {};
	#onChange = null;

	/**
	 * @param {Object} elements - DOM element references.
	 * @param {HTMLFormElement} elements.usernameForm
	 * @param {HTMLInputElement} elements.usernameInput
	 * @param {HTMLButtonElement} elements.usernameSubmit
	 * @param {HTMLElement} elements.usernameError
	 * @param {HTMLElement} elements.usernamePrompt
	 * @param {HTMLFormElement} elements.chatForm
	 * @param {HTMLInputElement} elements.chatInput
	 * @param {HTMLElement} elements.userInfoName
	 * @param {HTMLElement} elements.userInfoBadge
	 * @param {Function} onChange - Called when the auth state changes.
	 */
	constructor(elements, onChange) {
		this.#elements = elements;
		this.#onChange = onChange;

		this.#elements.usernameSubmit.disabled = true;
		this.#elements.chatInput.disabled = true;

		this.#elements.usernameForm.addEventListener("submit", (event) => this.#onSubmit(event));
	}

	get username() {
		return authSession.username;
	}

	get accountId() {
		return authSession.accountId;
	}

	get accountType() {
		return authSession.accountType;
	}

	get guestUuid() {
		return authSession.guestUuid;
	}

	get isAuthenticated() {
		return authSession.isAuthenticated;
	}

	get authToken() {
		return authSession.authToken;
	}

	get expiresAt() {
		return authSession.expiresAt;
	}

	get role() {
		return authSession.role;
	}

	async init() {
		const initResult = await authSession.init();

		if (initResult.hasSession) {
			const result = await authService.validateSession();
			if (result.valid) {
				const isGuest = result.accountType === "guest";
				const username = result.username || (isGuest ? initResult.savedUsername : null);
				authSession.setUser({ ...result, username });

				if (username) {
					this.#showChat();
				} else {
					this.#showGuestUsernamePrompt(initResult.savedUsername);
				}

				this.#updateUserInfoName();
				this.#notify(authSession.buildAuthResult(authSession.isAuthenticated));
				return;
			} else {
				authSession.clearStorage();
			}
		}

		if (initResult.hasGuestUuid) {
			const result = await authService.recoverGuestAccount(initResult.savedGuestUuid);
			if (result.success) {
				authSession.setUser(result);
				this.#showGuestUsernamePrompt(initResult.savedUsername);
				this.#updateUserInfoName();
				this.#notify(authSession.buildAuthResult(false));
				return;
			} else {
				authSession.clearStorage();
			}
		}

		const guestResult = await authService.createGuestAccount();
		if (guestResult.success) {
			authSession.setUser(guestResult);
			this.#showGuestUsernamePrompt(initResult.savedUsername);
			this.#updateUserInfoName();
			this.#notify(authSession.buildAuthResult(false));
		} else {
			this.#showPrompt();
			this.#elements.usernameError.textContent = t("auth.guestFailedCreate");
		}
	}

	#showPrompt() {
		this.#elements.usernamePrompt.removeAttribute("hidden");
		this.#elements.chatForm.setAttribute("hidden", "");
		this.#elements.usernameError.textContent = "";
		this.#elements.usernameInput.focus();
	}

	#showGuestUsernamePrompt(savedUsername) {
		const prefill = savedUsername || authSession.username || "";
		this.#elements.usernameInput.value = prefill;
		this.#showPrompt();
	}

	#showChat() {
		this.#elements.usernamePrompt.setAttribute("hidden", "");
		this.#elements.chatForm.removeAttribute("hidden");
		this.#elements.usernameError.textContent = "";
		this.#updateUserInfoName();
	}

	#enableChat() {
		this.#elements.chatInput.disabled = false;
	}

	#updateUserInfoName() {
		if (this.#elements.userInfoName) {
			this.#elements.userInfoName.textContent = authSession.username || "—";
		}
		this.#updateUserInfoBadge();
	}

	#updateUserInfoBadge() {
		const badge = this.#elements.userInfoBadge;
		if (!badge) {
			return;
		}
		if (authSession.isAuthenticated) {
			badge.textContent = "Logged in";
			badge.className = "user-info-badge user-info-badge--auth";
		} else if (authSession.accountType === "guest") {
			badge.textContent = "Guest";
			badge.className = "user-info-badge user-info-badge--guest";
		} else {
			badge.textContent = "";
			badge.className = "user-info-badge";
		}
	}

	#setConnectionStatus(connected) {
		this.#elements.usernameSubmit.disabled = !connected;
		if (!connected) {
			this.#elements.chatInput.disabled = true;
		}
	}

	async #onSubmit(event) {
		event.preventDefault();

		const username = this.#elements.usernameInput.value.trim();

		if (!username) {
			this.#elements.usernameError.textContent = t("auth.usernameRequired");
			return;
		}

		if (!/^[A-Za-z0-9_-]+$/.test(username)) {
			this.#elements.usernameError.textContent =
				t("auth.usernameRules");
			return;
		}

		const saved = await authService.setGuestUsername(authSession.guestUuid, username);
		if (!saved.success) {
			this.#elements.usernameError.textContent = saved.error || t("auth.usernameSetFailed");
			return;
		}

		const result = await authSession.updateGuestUsername(saved.username || username);
		if (!result.success) {
			this.#elements.usernameError.textContent = result.error || t("auth.usernameSetFailed");
			return;
		}
		invalidateUsernameById(authSession.accountId);

		this.#showChat();
		this.#enableChat();
		this.#updateUserInfoName();

		this.#notify({
			authenticated: false,
			username,
			accountId: authSession.accountId,
			accountType: authSession.accountType,
			guestUuid: authSession.guestUuid
		});

		this.#elements.chatInput.focus();
	}

	#notify(payload) {
		if (typeof this.#onChange === "function") {
			this.#onChange(payload);
		}
	}

	setConnection(connected) {
		this.#setConnectionStatus(connected);
	}

	async register(username, password, guestUuid = null) {
		const result = await authService.register(username, password, guestUuid);
		if (result.success) {
			authSession.setUser(result);
			this.#updateUserInfoName();
			this.#notify(authSession.buildAuthResult(true));
			return { success: true };
		}
		return { success: false, error: result.error };
	}

	async login(username, password) {
		const result = await authService.login(username, password);
		if (result.success) {
			authSession.setUser(result);
			this.#showChat();
			this.#enableChat();
			this.#updateUserInfoName();
			this.#notify(authSession.buildAuthResult(true));
			return { success: true };
		}
		return { success: false, error: result.error };
	}

	async logout() {
		await authService.logout();
		authSession.clearSession();

		this.#showPrompt();
		this.#elements.usernameError.textContent = "";
		this.#elements.chatInput.disabled = true;
		this.#updateUserInfoName();

		this.#notify({ authenticated: false });
	}

	async recoverGuest(guestUuid) {
		const result = await authService.recoverGuestAccount(guestUuid);
		if (result.success) {
			authSession.setUser(result);
			this.#showChat();
			this.#updateUserInfoName();
			this.#notify(authSession.buildAuthResult(false));
			return { success: true };
		}
		return { success: false, error: result.error };
	}

	async loadGuest(guestUuid) {
		const result = await authService.loadGuestAccount(guestUuid);
		if (!result.success) {
			return { success: false, error: result.error };
		}

		authSession.setUser(result);
		if (authSession.username) {
			this.#showChat();
		} else {
			this.#showGuestUsernamePrompt(null);
		}
		this.#updateUserInfoName();
		this.#notify(authSession.buildAuthResult(false));
		return { success: true };
	}
}

export const authController = (elements, onChange) => new AuthController(elements, onChange);