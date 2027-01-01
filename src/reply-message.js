const REPLY_PREFIX_REGEX = /^\[reply:([^|\]]+)\|([^|\]]*)\|([^\]]*)\]\s+([\s\S]+)$/;
const MAX_AUTHOR_LEN = 32;
const MAX_SNIPPET_LEN = 80;

function sanitizeField(value, maxLen) {
	const clean = String(value ?? "")
		.replace(/[\r\n]+/g, " ")
		.replace(/\|/g, "/")
		.replace(/\]/g, ")")
		.replace(/\s+/g, " ")
		.trim();
	if (clean.length <= maxLen) {
		return clean;
	}
	return `${clean.slice(0, maxLen - 1)}\u2026`;
}

/**
 * Parse a chat message that starts with a `[reply:ref|author|snippet]` tag.
 *
 * @param {string} message
 * @returns {{ ref: string, replyToId: number|null, author: string, snippet: string, body: string } | null}
 */
export function parseReplyMessage(message) {
	if (typeof message !== "string") {
		return null;
	}
	const match = message.match(REPLY_PREFIX_REGEX);
	if (!match) {
		return null;
	}
	const rawRef = match[1];
	let replyToId = null;
	let ref = rawRef;
	if (/^[0-9]+$/.test(rawRef)) {
		replyToId = Number(rawRef);
		ref = `id:${rawRef}`;
	} else if (/^id:[0-9]+$/.test(rawRef)) {
		replyToId = Number(rawRef.slice(3));
	}
	return {
		ref,
		replyToId: Number.isSafeInteger(replyToId) && replyToId > 0 ? replyToId : null,
		author: match[2],
		snippet: match[3],
		body: match[4],
	};
}

/**
 * Format an outgoing chat message with a reply prefix when replying.
 * Sends the compact `[reply:<id>] <body>` form when a server id is known so
 * the server attaches the authoritative author/snippet without wasting payload bytes.
 *
 * @param {{ id?: string|number|null, createdAt?: number|null, author?: string, snippet?: string }|null} replyTarget
 * @param {string} body
 * @returns {string}
 */
export function formatReplyMessage(replyTarget, body) {
	if (!replyTarget || !body) {
		return body;
	}
	if (replyTarget.id != null && /^[0-9]+$/.test(String(replyTarget.id))) {
		return `[reply:${replyTarget.id}] ${body}`;
	}
	const ref = `ts:${replyTarget.createdAt ?? Date.now()}`;
	const author = sanitizeField(replyTarget.author || "Unknown", MAX_AUTHOR_LEN);
	const snippet = sanitizeField(replyTarget.snippet || "", MAX_SNIPPET_LEN);
	return `[reply:${ref}|${author}|${snippet}] ${body}`;
}
