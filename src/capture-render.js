/**
 * Helpers for fetching and rendering frame captures (screenshots).
 *
 * Captures are stored on the server as binary frame buffers and rendered
 * client-side by the Emscripten player. The player loads game assets
 * (charsets, chipsets, panoramas, ...) asynchronously, so a capture from a
 * location the client has not visited yet must wait for its resources to be
 * downloaded before rendering, otherwise sprites render as missing graphics.
 */

/**
 * Fetch the raw binary frame buffer for a capture.
 *
 * @param {string} captureId - 14-character capture identifier
 * @param {string} gameId - Game id
 * @returns {Promise<Uint8Array>}
 */
export async function fetchCaptureBinary(captureId, gameId) {
	const response = await fetch(
		`/captures/${encodeURIComponent(gameId)}/${encodeURIComponent(captureId)}`
	);
	if (!response.ok) {
		throw new Error(`Failed to load capture: ${response.status}`);
	}
	return new Uint8Array(await response.arrayBuffer());
}

/**
 * Render a capture to a base64 PNG string using the Emscripten player.
 *
 * Waits until every resource referenced by the capture is available locally
 * before rendering. Returns null when the player API is unavailable or the
 * render fails.
 *
 * @param {object} player - The player iframe's `easyrpgPlayer` instance
 * @param {string} captureId - 14-character capture identifier
 * @param {string} gameId - Game id
 * @returns {Promise<string|null>} base64-encoded PNG data (no data: prefix)
 */
export async function renderCaptureToPng(player, captureId, gameId) {
	if (!player || typeof player.renderFrameBufferFromBinary !== "function") {
		console.warn("[Capture] player.renderFrameBufferFromBinary not available");
		return null;
	}

	const binaryData = await fetchCaptureBinary(captureId, gameId);
	console.log(`[Capture] Fetched ${captureId}: ${binaryData.length} bytes`);

	const uint8array = new player.Uint8Array();
	for (let i = 0; i < binaryData.length; i++) {
		uint8array.push_back(binaryData[i]);
	}

	if (typeof player.ensureFrameBufferResources === "function") {
		let pending = 1;
		let attempts = 0;
		while (pending > 0 && attempts < 600) {
			pending = player.ensureFrameBufferResources(uint8array);
			if (pending > 0) {
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			attempts++;
		}
		if (pending > 0) {
			console.warn(`[Capture] Gave up waiting for ${pending} resources`);
		}
	}

	const pngBase64 = await player.renderFrameBufferFromBinary(uint8array);
	console.log(
		"[Capture] renderFrameBufferFromBinary:",
		pngBase64 ? `${pngBase64.length} chars` : "empty/null"
	);
	return pngBase64 || null;
}