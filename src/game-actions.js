export async function downloadGameScreenshot(playerFrame, gameId) {
	const canvas = playerFrame?.contentDocument?.getElementById("canvas");
	if (!canvas || typeof canvas.toBlob !== "function" || !canvas.width || !canvas.height) {
		throw new Error("The game canvas is not ready for a screenshot.");
	}

	const blob = await new Promise((resolve, reject) => {
		try {
			canvas.toBlob((result) => {
				if (result) {
					resolve(result);
				} else {
					reject(new Error("The game screenshot could not be created."));
				}
			}, "image/png");
		} catch (error) {
			reject(error);
		}
	});

	const safeGameId = gameId.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "game";
	const timestamp = new Date().toISOString().replaceAll(":", "-");
	const imageUrl = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = imageUrl;
	link.download = `${safeGameId}-${timestamp}.png`;
	document.body.append(link);
	try {
		link.click();
	} finally {
		link.remove();
		window.setTimeout(() => URL.revokeObjectURL(imageUrl), 1000);
	}
}

export function createFullscreenApi(gameMain) {
	const enabled = document.fullscreenEnabled && !!gameMain;
	return {
		enabled,
		isActive: () => document.fullscreenElement === gameMain,
		async toggle() {
			if (document.fullscreenElement) {
				return document.exitFullscreen();
			}
			return gameMain.requestFullscreen();
		},
	};
}

export function setupScreenshotButton(screenshotButton, screenshotStatus, downloadScreenshot) {
	let screenshotStatusTimeout;
	if (screenshotButton && screenshotStatus) {
		screenshotButton.disabled = false;
		screenshotButton.addEventListener("click", async () => {
			window.clearTimeout(screenshotStatusTimeout);
			screenshotButton.disabled = true;
			screenshotStatus.textContent = "";
			try {
				await downloadScreenshot();
				screenshotStatus.textContent = "Screenshot downloaded.";
				screenshotStatusTimeout = window.setTimeout(() => {
					screenshotStatus.textContent = "";
				}, 2500);
			} catch (error) {
				console.error("Could not download game screenshot:", error);
				screenshotStatus.textContent = error instanceof Error ? error.message : String(error);
			} finally {
				screenshotButton.disabled = false;
			}
		});
	}
}

export function setupFullscreenButton(fullscreenButton, getFullscreenApi) {
	if (fullscreenButton) {
		const updateFullscreenButton = () => {
			const fullscreen = getFullscreenApi();
			const enabled = !!fullscreen?.enabled;
			const active = fullscreen?.isActive() ?? false;
			fullscreenButton.hidden = !enabled;
			fullscreenButton.disabled = !enabled;
			fullscreenButton.classList.toggle("is-fullscreen", active);
			const label = active ? "Exit fullscreen" : "Enter fullscreen";
			fullscreenButton.setAttribute("aria-label", label);
			fullscreenButton.title = label;
		};
		fullscreenButton.addEventListener("click", async () => {
			const fullscreen = getFullscreenApi();
			if (!fullscreen?.enabled) {
				updateFullscreenButton();
				return;
			}
			fullscreenButton.disabled = true;
			try {
				await fullscreen.toggle();
			} catch (error) {
				console.error("Could not toggle fullscreen", error);
			} finally {
				updateFullscreenButton();
			}
		});
		document.addEventListener("fullscreenchange", updateFullscreenButton);
		updateFullscreenButton();
	}
}