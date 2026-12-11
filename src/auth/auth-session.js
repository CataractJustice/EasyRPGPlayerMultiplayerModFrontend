import {
	STORAGE_KEY_GUEST_USERNAME,
	STORAGE_KEY_GUEST_UUID,
	STORAGE_KEY_ACCOUNT_ID,
	STORAGE_KEY_ACCOUNT_TYPE,
	STORAGE_KEY_AUTH_TOKEN
} from "../config.js";
import { loadItem, saveItem, removeItem } from "../storage.js";
import { invalidateUsernameById } from "../api-users.js";

export class AuthSession {
	#username = null;
	#accountId = null;
	#accountType = null;
	#guestUuid = null;
	#authToken = null;
	#isAuthenticated = false;
	#expiresAt = null;
	#role = 0;

	get username() {
		return this.#username;
	}

	get accountId() {
		return this.#accountId;
	}

	get accountType() {
		return this.#accountType;
	}

	get guestUuid() {
		return this.#guestUuid;
	}

	get authToken() {
		return this.#authToken;
	}

	get isAuthenticated() {
		return this.#isAuthenticated;
	}

	get expiresAt() {
		return this.#expiresAt;
	}

	get role() {
		return this.#role;
	}

	async init() {
		const savedToken = loadItem(STORAGE_KEY_AUTH_TOKEN);
		const savedAccountId = loadItem(STORAGE_KEY_ACCOUNT_ID);
		const savedAccountType = loadItem(STORAGE_KEY_ACCOUNT_TYPE);
		const savedGuestUuid = loadItem(STORAGE_KEY_GUEST_UUID);
		const rawSavedUsername = loadItem(STORAGE_KEY_GUEST_USERNAME);
		const savedUsername = rawSavedUsername && rawSavedUsername !== "null" ? rawSavedUsername : null;

		if (savedToken && savedAccountId) {
			this.#authToken = savedToken;
			this.#accountId = savedAccountId;
			this.#accountType = savedAccountType;
			this.#guestUuid = savedGuestUuid;
			this.#username = savedUsername;

			return {
				hasSession: true,
				savedUsername,
				savedToken,
				savedAccountId,
				savedAccountType,
				savedGuestUuid
			};
		}

		if (savedGuestUuid) {
			return {
				hasSession: false,
				hasGuestUuid: true,
				savedGuestUuid,
				savedUsername
			};
		}

		return { hasSession: false, hasGuestUuid: false };
	}

	setUser(data) {
		this.#accountId = data.accountId;
		this.#accountType = data.accountType;
		this.#username = data.username;
		this.#guestUuid = data.guestUuid;
		this.#authToken = data.authToken;
		this.#expiresAt = data.expiresAt || null;
		this.#role = Number(data.role) || 0;
		this.#isAuthenticated = data.accountType === "registered";

		this.saveToStorage(data);
	}

	saveToStorage(data) {
		saveItem(STORAGE_KEY_AUTH_TOKEN, data.authToken || "");
		saveItem(STORAGE_KEY_ACCOUNT_ID, data.accountId);
		saveItem(STORAGE_KEY_ACCOUNT_TYPE, data.accountType);
		saveItem(STORAGE_KEY_GUEST_UUID, data.guestUuid || "");

		if (data.accountType === "guest" && typeof data.username === "string" && data.username) {
			saveItem(STORAGE_KEY_GUEST_USERNAME, data.username);
		} else {
			removeItem(STORAGE_KEY_GUEST_USERNAME);
		}
	}

	clearStorage() {
		removeItem(STORAGE_KEY_AUTH_TOKEN);
		removeItem(STORAGE_KEY_ACCOUNT_ID);
		removeItem(STORAGE_KEY_ACCOUNT_TYPE);
		removeItem(STORAGE_KEY_GUEST_UUID);
		removeItem(STORAGE_KEY_GUEST_USERNAME);
	}

	clearSession() {
		this.#authToken = null;
		this.#accountId = null;
		this.#accountType = null;
		this.#username = null;
		this.#guestUuid = null;
		this.#isAuthenticated = false;
		this.#expiresAt = null;
		this.#role = 0;
		this.clearStorage();
	}

	async updateGuestUsername(username) {
		if (!this.#guestUuid) {
			return { success: false, error: "No guest account" };
		}

		this.#username = username;
		saveItem(STORAGE_KEY_GUEST_USERNAME, username);

		return { success: true, username };
	}

	buildAuthResult(authenticated) {
		return {
			authenticated,
			username: this.#username,
			accountId: this.#accountId,
			accountType: this.#accountType,
			guestUuid: this.#guestUuid,
			authToken: this.#authToken,
			expiresAt: this.#expiresAt,
			role: this.#role
		};
	}
}

export const authSession = new AuthSession();