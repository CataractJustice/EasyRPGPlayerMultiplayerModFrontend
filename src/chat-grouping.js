/**
 * Groups chat messages: a message from the same author, with the same scope
 * (local/global/personal), sent within a few minutes of the one above it is a
 * follow-up. It gets .chat-message--continued and the game styled chat shows
 * it without its header line (styles/chat-system.css).
 *
 * The marks are refreshed whenever messages are added, removed or loaded from
 * history, so they stay right at the edges of the loaded window too.
 */

export const GROUP_WINDOW_MS = 5 * 60 * 1000;

/** Whether `current` continues `previous` (both message datasets, or null). */
export function isContinuation(previous, current) {
	if (!previous || !current || !current.authorId || current.authorId !== previous.authorId) {
		return false;
	}
	if (current.global !== previous.global || current.personal !== previous.personal) {
		return false;
	}
	const gap = Number(current.createdAt) - Number(previous.createdAt);
	return Number.isFinite(gap) && gap >= 0 && gap <= GROUP_WINDOW_MS;
}

function refresh(container) {
	let previous = null;
	for (const element of container.children) {
		const isMessage = element.classList.contains("chat-message") && !element.classList.contains("chat-message--system");
		const data = isMessage ? element.dataset : null;
		element.classList.toggle("chat-message--continued", isContinuation(previous, data));
		previous = data;
	}
}

export function setupChatGrouping(container) {
	if (!container) return;
	let queued = false;
	// Once per frame at most, however many messages arrive at once
	new MutationObserver(() => {
		if (queued) return;
		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			refresh(container);
		});
	}).observe(container, { childList: true });
	refresh(container);
}
