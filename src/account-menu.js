export function setupAccountMenu(auth, updateAccountMenu) {
	const menuToggle = document.getElementById("account-menu-toggle");
	const menu = document.getElementById("account-menu");
	const accountInfoBtn = document.getElementById("account-info-btn");
	const registerBtn = document.getElementById("register-btn");
	const loginBtn = document.getElementById("login-btn");
	const loadGuestBtn = document.getElementById("load-guest-btn");
	const logoutBtn = document.getElementById("logout-btn");

	if (!menuToggle || !menu) return;

	menuToggle.addEventListener("click", (e) => {
		e.stopPropagation();
		const isOpen = menu.classList.contains("account-menu--open");
		menu.classList.toggle("account-menu--open", !isOpen);
		menu.hidden = isOpen;
		menuToggle.setAttribute("aria-expanded", String(!isOpen));
		updateAccountMenu(auth);
	});

	document.addEventListener("click", (e) => {
		if (!menu.contains(e.target) && e.target !== menuToggle) {
			menu.classList.remove("account-menu--open");
			menu.hidden = true;
			menuToggle.setAttribute("aria-expanded", "false");
		}
	});

	menu.addEventListener("click", () => {
		menu.classList.remove("account-menu--open");
		menu.hidden = true;
		menuToggle.setAttribute("aria-expanded", "false");
	});

	accountInfoBtn?.addEventListener("click", () => window.openAccountInfoDialog?.());
	registerBtn?.addEventListener("click", () => window.openRegisterDialog?.());
	loginBtn?.addEventListener("click", () => window.openLoginDialog?.());
	loadGuestBtn?.addEventListener("click", () => window.openLoadGuestDialog?.());
	logoutBtn?.addEventListener("click", async () => {
		await auth.logout();
		window.reloadPage?.();
	});
}

export function updateAccountMenu(auth) {
	const registerBtn = document.getElementById("register-btn");
	const loginBtn = document.getElementById("login-btn");
	const loadGuestBtn = document.getElementById("load-guest-btn");
	const logoutBtn = document.getElementById("logout-btn");

	if (auth.isAuthenticated) {
		registerBtn?.setAttribute("hidden", "");
		loginBtn?.setAttribute("hidden", "");
		loadGuestBtn?.setAttribute("hidden", "");
		logoutBtn?.removeAttribute("hidden");
	} else {
		registerBtn?.removeAttribute("hidden");
		loginBtn?.removeAttribute("hidden");
		loadGuestBtn?.removeAttribute("hidden");
		logoutBtn?.setAttribute("hidden", "");
	}
}