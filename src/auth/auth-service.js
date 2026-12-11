import { getApiBaseUrl } from "../config.js";

export class AuthService {
	async createGuestAccount() {
		try {
			const response = await fetch(`${getApiBaseUrl()}/api/auth/guest`, {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" }
			});
			const data = await response.json();
			if (data.accountId && data.guestUuid) {
				return {
					success: true,
					accountId: data.accountId,
					accountType: data.accountType,
					username: data.username || null,
					guestUuid: data.guestUuid
				};
			}
			return { success: false, error: data.error };
		} catch (error) {
			console.error("Failed to create guest account:", error);
			return { success: false, error: error.message };
		}
	}

	async loadGuestAccount(guestUuid) {
		try {
			const response = await fetch(`${getApiBaseUrl()}/api/auth/guest/load`, {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ guestUuid })
			});
			const data = await response.json();
			if (data.accountId && data.guestUuid) {
				return {
					success: true,
					accountId: data.accountId,
					accountType: data.accountType,
					username: data.username || null,
					guestUuid: data.guestUuid,
					authToken: data.authToken
				};
			}
			return { success: false, error: data.error };
		} catch (error) {
			console.error("Failed to load guest account:", error);
			return { success: false, error: error.message };
		}
	}

	async recoverGuestAccount(guestUuid) {
		try {
			const response = await fetch(`${getApiBaseUrl()}/api/auth/guest/recover`, {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ guestUuid })
			});
			const data = await response.json();
			if (data.accountId && data.guestUuid) {
				return {
					success: true,
					accountId: data.accountId,
					accountType: data.accountType,
					username: data.username || null,
					guestUuid: data.guestUuid,
					role: data.role ?? 0,
					authToken: data.authToken,
					expiresAt: data.expiresAt,
					ttlDays: data.ttlDays
				};
			}
			return { success: false, error: data.error };
		} catch (error) {
			console.error("Failed to recover guest account:", error);
			return { success: false, error: error.message };
		}
	}

	async validateSession() {
		try {
			const response = await fetch(`${getApiBaseUrl()}/api/auth/me`, {
				credentials: "include",
				headers: { "Content-Type": "application/json" }
			});
			const data = await response.json();
			if (data.authenticated && data.accountId) {
				return {
					valid: true,
					accountId: data.accountId,
					accountType: data.accountType,
					username: data.username,
					guestUuid: data.guestUuid,
					role: data.role ?? 0,
					authToken: data.authToken,
					achievements: data.achievements,
					items: data.items,
					progress: data.progress,
					customData: data.customData
				};
			}
			return { valid: false };
		} catch (error) {
			console.error("Failed to validate session:", error);
			return { valid: false };
		}
	}

	async register(username, password, guestUuid = null) {
		try {
			const response = await fetch(`${getApiBaseUrl()}/api/auth/register`, {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ guestUuid: guestUuid || null, username, password })
			});
			const data = await response.json();
			if (data.accountId) {
				return {
					success: true,
					accountId: data.accountId,
					accountType: "registered",
					username: data.username,
					guestUuid: null,
					role: data.role ?? 0,
					authToken: data.authToken,
					expiresAt: null,
					ttlDays: null
				};
			}
			return { success: false, error: data.error };
		} catch (error) {
			console.error("Registration failed:", error);
			return { success: false, error: error.message };
		}
	}

	async login(username, password) {
		try {
			const response = await fetch(`${getApiBaseUrl()}/api/auth/login`, {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username, password })
			});
			const data = await response.json();
			if (data.accountId) {
				return {
					success: true,
					accountId: data.accountId,
					accountType: "registered",
					username: data.username,
					guestUuid: null,
					role: data.role ?? 0,
					authToken: data.authToken,
					expiresAt: null,
					ttlDays: null
				};
			}
			return { success: false, error: data.error };
		} catch (error) {
			console.error("Login failed:", error);
			return { success: false, error: error.message };
		}
	}

	async logout() {
		try {
			await fetch(`${getApiBaseUrl()}/api/auth/logout`, {
				method: "POST",
				credentials: "include"
			});
		} catch (error) {
			console.error("Logout failed:", error);
		}
	}

	async setGuestUsername(guestUuid, username) {
		try {
			const response = await fetch(`${getApiBaseUrl()}/api/auth/guest/name`, {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username })
			});
			const data = await response.json();
			if (data.accountId) {
				return { success: true, username: data.username };
			}
			return { success: false, error: data.error };
		} catch (error) {
			console.error("Failed to persist guest name:", error);
			return { success: false, error: error.message };
		}
	}
}

export const authService = new AuthService();