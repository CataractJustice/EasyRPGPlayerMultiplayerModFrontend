export async function downloadGameScreenshot(playerFrame, gameId) {
	const canvas = playerFrame?.contentDocument?.getElementById("canvas");
	if (!canvas || typeof canvas.toBlob !== "function" || !canvas.width || !canvas.height) {
		throw new Error(t("error.gameCanvasNotReady"));
	}

	const blob = await new Promise((resolve, reject) => {
		try {
			canvas.toBlob((result) => {
				if (result) {
					resolve(result);
				} else {
					reject(new Error(t("error.screenshotNotCreated")));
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
				screenshotStatus.textContent = t("save.status.screenshotDownloaded");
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

export async function testFrameCapture(playerFrame) {
	const player = playerFrame?.contentWindow?.easyrpgPlayer;
	if (!player || !player.api) {
		throw new Error("Player API not ready");
	}

	// Get PNG data as base64 string from C++
	const pngBase64 = await player.api.testFrameCapture();
	if (!pngBase64 || pngBase64.length === 0) {
		throw new Error("Frame capture returned empty data");
	}

	// Create data URI directly from base64
	const dataUri = "data:image/png;base64," + pngBase64;

	// Create image element and append to parent document
	const img = document.createElement("img");
	img.src = dataUri;
	img.alt = "Frame capture test result";
	img.style.maxWidth = "100%";
	img.style.height = "auto";
	img.style.border = "2px solid #444";
	img.style.margin = "10px";

	// Add to parent document (the game page)
	const parentDoc = window.parent.document || document;
	const container = parentDoc.getElementById("frame-capture-test-results");
	if (container) {
		container.appendChild(img);
	} else {
		// Create a container if it doesn't exist
		const newContainer = parentDoc.createElement("div");
		newContainer.id = "frame-capture-test-results";
		newContainer.style.position = "fixed";
		newContainer.style.bottom = "10px";
		newContainer.style.right = "10px";
		newContainer.style.maxWidth = "500px";
		newContainer.style.maxHeight = "300px";
		newContainer.style.overflow = "auto";
		newContainer.style.zIndex = "10000";
		newContainer.style.background = "rgba(0,0,0,0.8)";
		newContainer.style.padding = "10px";
		newContainer.style.borderRadius = "8px";
		newContainer.appendChild(img);
		parentDoc.body.appendChild(newContainer);
	}

	return dataUri;
}

export function setupFrameCaptureTestButton(button, playerFrame) {
	if (button) {
		button.disabled = false;
		button.addEventListener("click", async () => {
			button.disabled = true;
			button.textContent = "Processing...";
			try {
				await testFrameCapture(playerFrame);
				button.textContent = "Frame Capture Test";
			} catch (error) {
				console.error("Frame capture test failed:", error);
				button.textContent = "Error: " + (error instanceof Error ? error.message : String(error));
				setTimeout(() => {
					button.textContent = "Frame Capture Test";
				}, 3000);
			} finally {
				button.disabled = false;
			}
		});
	}
}