import { saveCapture } from "./api-captures.js";
import { t } from "./i18n.js";

export function downloadBlob(blob, filename) {
	const imageUrl = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = imageUrl;
	link.download = filename;
	document.body.append(link);
	try {
		link.click();
	} finally {
		link.remove();
		window.setTimeout(() => URL.revokeObjectURL(imageUrl), 1000);
	}
}

export async function captureGameScreenshot(playerFrame, gameId) {
	const canvas = playerFrame?.contentDocument?.getElementById("canvas");
	if (!canvas || typeof canvas.toBlob !== "function" || !canvas.width || !canvas.height) {
		throw new Error(t("error.gameCanvasNotReady"));
	}

	const [blob, rawBuffer] = await Promise.all([
		new Promise((resolve, reject) => {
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
		}),
		createFrameCapture(playerFrame)
			.then((res) => res.rawBuffer)
			.catch((error) => {
				console.warn("Frame capture unavailable:", error);
				return null;
			}),
	]);

	const safeGameId = String(gameId || "game").replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "game";
	const timestamp = new Date().toISOString().replaceAll(":", "-");
	return {
		blob,
		filename: `${safeGameId}-${timestamp}.png`,
		rawBuffer,
		gameId,
	};
}

export async function downloadGameScreenshot(playerFrame, gameId) {
	const capture = await captureGameScreenshot(playerFrame, gameId);
	downloadBlob(capture.blob, capture.filename);
	if (capture.rawBuffer) {
		await uploadCapturedFrame(capture.rawBuffer, gameId).catch((error) => {
			console.warn("Frame capture failed:", error);
		});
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

export function setupScreenshotButton(screenshotButton, downloadScreenshot) {
	if (screenshotButton) {
		screenshotButton.disabled = false;
		screenshotButton.addEventListener("click", async () => {
			screenshotButton.disabled = true;
			try {
				await downloadScreenshot();
			} catch (error) {
				console.error("Could not download game screenshot:", error);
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

export async function uploadCapturedFrame(rawBuffer, gameId) {
	if (!gameId || !rawBuffer) {
		throw new Error("Missing game or frame data");
	}
	const uploadResult = await uploadFrameBuffer(rawBuffer, gameId);
	if (!uploadResult.success) {
		throw new Error(uploadResult.error || "Upload failed");
	}
	const captureId = uploadResult.filename?.replace(/\.bin$/, "");
	if (!captureId) {
		throw new Error("Invalid capture ID returned by server");
	}
	await saveCapture(captureId, gameId).catch(() => {});
	return captureId;
}