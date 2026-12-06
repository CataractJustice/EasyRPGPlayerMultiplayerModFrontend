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

export async function createFrameCapture(playerFrame) {
	const player = playerFrame?.contentWindow?.easyrpgPlayer;
	if (!player) {
		throw new Error("Player API not ready");
	}

	// Get raw frame buffer as Uint8Array from C++ via Module
	const rawBuffer = await player.createFrameBuffer();
	if (!rawBuffer || rawBuffer.length === 0) {
		throw new Error("Frame capture returned empty data");
	}

	return { rawBuffer };
}

export async function uploadFrameBuffer(rawBuffer, gameId) {
	const parentDoc = window.parent.document || document;
	
	// Get auth token from parent if available (optional for guests)
	const authToken = parentDoc.cookie?.match(/auth_token=([^;]+)/)?.[1] || 
		sessionStorage.getItem('authToken') ||
		localStorage.getItem('authToken');

	console.log("Uploading raw frame buffer for game:", gameId, "auth:", !!authToken, "size:", rawBuffer.length);

	// Ensure we have a Uint8Array
	const binaryData = rawBuffer instanceof Uint8Array ? rawBuffer : new Uint8Array(rawBuffer);

	const headers = {
		'Content-Type': 'application/octet-stream',
		'X-Game-Id': gameId
	};

	// Only add Authorization header if token exists
	if (authToken) {
		headers['Authorization'] = `Bearer ${authToken}`;
	}

	try {
		const response = await fetch('/api/frame-buffer/upload?game=' + encodeURIComponent(gameId), {
			method: 'POST',
			headers: headers,
			body: binaryData,
			credentials: 'include'
		});

		console.log("Upload response status:", response.status);

		const result = await response.json();
		if (!response.ok) {
			throw new Error(result.error || 'Upload failed');
		}
		console.log(`Raw frame buffer uploaded: ${result.filename} (${result.size} bytes)`);
		return { success: true, ...result };
	} catch (error) {
		console.error("Failed to upload frame buffer:", error);
		return { success: false, error: error.message };
	}
}

export function setupFrameCaptureButton(button, playerFrame, gameId) {
	if (button) {
		button.disabled = false;
		button.addEventListener("click", async () => {
			button.disabled = true;
			try {
				const { rawBuffer } = await createFrameCapture(playerFrame);

				// Upload the capture to the server if a game is set
				if (gameId && rawBuffer) {
					const uploadResult = await uploadFrameBuffer(rawBuffer, gameId);
					if (uploadResult.success) {
						// Insert the capture reference into the chat input
						const captureRef = `[${uploadResult.filename.replace('.bin', '')}]`;
						const chatInput = document.getElementById("chat-input");
						if (chatInput) {
							chatInput.value = captureRef;
							chatInput.focus();
						}
					} else {
						console.warn(`Frame buffer upload failed: ${uploadResult.error}`);
					}
				} else {
					console.warn("No gameId or rawBuffer, skipping upload");
				}
			} catch (error) {
				console.error("Frame capture failed:", error);
				button.textContent = "Error: " + (error instanceof Error ? error.message : String(error));
			} finally {
				button.disabled = false;
			}
		});
	}
}