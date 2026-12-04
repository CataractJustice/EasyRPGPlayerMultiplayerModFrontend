export function setupAuthDialogs(auth) {
	// Register dialog
	const registerDialog = document.getElementById("register-dialog");
	const registerForm = document.getElementById("register-form");
	const registerError = document.getElementById("register-error");
	
	window.openRegisterDialog = () => {
		registerError.textContent = "";
		registerForm.reset();
		// A logged-in guest converts their own account: prefill their guest
		// UUID so registering preserves all their existing data.
		const guestUuidField = document.getElementById("register-guest-uuid");
		if (guestUuidField) {
			guestUuidField.value = auth.accountType === "guest" ? (auth.guestUuid || "") : "";
		}
		const usernameField = document.getElementById("register-username");
		if (usernameField && auth.accountType === "guest" && auth.username) {
			usernameField.value = auth.username;
		}
		registerDialog.showModal();
	};
	window.closeRegisterDialog = () => registerDialog.close();
	
	registerForm?.addEventListener("submit", async (e) => {
		e.preventDefault();
		const username = document.getElementById("register-username").value.trim();
		const password = document.getElementById("register-password").value;
		const confirm = document.getElementById("register-password-confirm").value;
		const guestUuid = document.getElementById("register-guest-uuid").value.trim();
		
		if (password !== confirm) {
			registerError.textContent = "Passwords do not match.";
			return;
		}
		if (!/^[A-Za-z0-9_-]+$/.test(username)) {
			registerError.textContent = "Username may only contain letters, numbers, dashes (-) and underscores (_).";
			return;
		}
		if (password.length < 8) {
			registerError.textContent = "Password must be at least 8 characters.";
			return;
		}
		
		const result = await auth.register(username, password, guestUuid || null);
		if (result.success) {
			registerDialog.close();
			window.reloadPage?.();
		} else {
			registerError.textContent = result.error || "Registration failed.";
		}
	});

	// Login dialog
	const loginDialog = document.getElementById("login-dialog");
	const loginForm = document.getElementById("login-form");
	const loginError = document.getElementById("login-error");
	
	window.openLoginDialog = () => {
		loginError.textContent = "";
		loginForm.reset();
		loginDialog.showModal();
	};
	window.closeLoginDialog = () => loginDialog.close();
	
	loginForm?.addEventListener("submit", async (e) => {
		e.preventDefault();
		const username = document.getElementById("login-username").value.trim();
		const password = document.getElementById("login-password").value;
		
		const result = await auth.login(username, password);
		if (result.success) {
			loginDialog.close();
			window.reloadPage?.();
		} else {
			loginError.textContent = result.error || "Login failed.";
		}
	});

	document.getElementById("login-to-load")?.addEventListener("click", (e) => {
		e.preventDefault();
		loginDialog.close();
		window.openLoadGuestDialog?.();
	});
	
	document.getElementById("login-to-register")?.addEventListener("click", (e) => {
		e.preventDefault();
		loginDialog.close();
		window.openRegisterDialog?.();
	});

	// Load guest dialog
	const loadGuestDialog = document.getElementById("load-guest-dialog");
	const loadGuestForm = document.getElementById("load-guest-form");
	const loadGuestError = document.getElementById("load-guest-error");
	
	window.openLoadGuestDialog = () => {
		loadGuestError.textContent = "";
		loadGuestForm.reset();
		loadGuestDialog.showModal();
	};
	window.closeLoadGuestDialog = () => loadGuestDialog.close();
	
	loadGuestForm?.addEventListener("submit", async (e) => {
		e.preventDefault();
		const guestUuid = document.getElementById("load-guest-uuid").value.trim();
		
		const result = await auth.loadGuest(guestUuid);
		if (result.success) {
			loadGuestDialog.close();
			window.reloadPage?.();
		} else {
			loadGuestError.textContent = result.error || "Failed to load guest account.";
		}
	});

	// Account info dialog
	const accountInfoDialog = document.getElementById("account-info-dialog");
	
	window.openAccountInfoDialog = () => {
		window.updateAccountInfoDialog?.(auth);
		accountInfoDialog.showModal();
	};
	window.closeAccountInfoDialog = () => accountInfoDialog.close();
}