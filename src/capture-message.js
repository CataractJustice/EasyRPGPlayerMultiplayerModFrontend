// Regex to match capture references: [14-char-alphanumeric] optionally followed by text
const CAPTURE_REF_REGEX = /^\[([A-Za-z0-9]{14})\](?:\s+([\s\S]*))?$/;

/**
 * Parse a chat message that starts with a 14-character capture tag.
 *
 * @param {string} message
 * @returns {{ captureId: string, text: string } | null}
 */
export function parseCaptureMessage(message) {
	if (typeof message !== "string") {
		return null;
	}
	const match = message.match(CAPTURE_REF_REGEX);
	if (!match) {
		return null;
	}
	return {
		captureId: match[1],
		text: (match[2] ?? "").trim(),
	};
}

/**
 * Format an outgoing chat message with an optional attached capture ID.
 *
 * @param {string} text
 * @param {string|null} captureId
 * @returns {string}
 */
export function formatOutgoingMessage(text, captureId) {
	const trimmed = typeof text === "string" ? text.trim() : "";
	if (!captureId) {
		return trimmed;
	}
	return trimmed ? `[${captureId}] ${trimmed}` : `[${captureId}]`;
}
