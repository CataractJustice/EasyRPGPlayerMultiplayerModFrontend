/**
 * Smooth scrolling for a scrollable element (the chat message log).
 *
 * Mouse wheel notches and scrollBy()/scrollToBottom() glide to their target
 * instead of jumping, at the same speed as the in-game chat log. Trackpads
 * already send small, smooth steps, so they keep the browser's own scrolling.
 */

// Pixels per wheel "line" (Firefox reports lines instead of pixels)
const LINE_HEIGHT = 40;
// Pixel wheel steps smaller than this come from trackpads
const TRACKPAD_STEP = 50;
// Higher is faster: covers most of the way in about 0.15 seconds
const SPEED = 20;

export function createSmoothScroller(element) {
	let target = 0;
	let position = 0;
	let frame = 0;
	let lastTime = 0;

	const maxScroll = () => Math.max(0, element.scrollHeight - element.clientHeight);

	function step(time) {
		frame = 0;
		// Moved by something else meanwhile (scroll bar drag, trackpad...): stop gliding
		if (Math.abs(element.scrollTop - position) > 2) {
			return;
		}
		const dt = Math.min(Math.max(time - lastTime, 0) / 1000, 0.1);
		lastTime = time;
		target = Math.min(target, maxScroll());
		position += (target - position) * (1 - Math.exp(-dt * SPEED));
		if (Math.abs(target - position) < 0.5) {
			position = target;
		}
		element.scrollTop = position;
		if (position !== target) {
			frame = requestAnimationFrame(step);
		}
	}

	function scrollTo(value) {
		if (!frame) {
			// Start from wherever the log is now
			position = element.scrollTop;
			lastTime = performance.now();
		}
		target = Math.max(0, Math.min(maxScroll(), value));
		if (!frame && target !== position) {
			frame = requestAnimationFrame(step);
		}
	}

	function scrollBy(delta) {
		scrollTo((frame ? target : element.scrollTop) + delta);
	}

	element.addEventListener("wheel", (event) => {
		// Ctrl + wheel zooms the page
		if (event.ctrlKey || event.deltaY === 0) {
			return;
		}
		let delta = event.deltaY;
		if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
			delta *= LINE_HEIGHT;
		} else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
			delta *= element.clientHeight;
		} else if (Math.abs(delta) < TRACKPAD_STEP) {
			return;
		}
		// Already at the end in that direction: leave the wheel to the page
		const from = frame ? target : element.scrollTop;
		if ((delta < 0 && from <= 0) || (delta > 0 && from >= maxScroll())) {
			return;
		}
		event.preventDefault();
		scrollBy(delta);
	}, { passive: false });

	return {
		scrollBy,
		scrollToBottom() {
			scrollTo(maxScroll());
		},
		/** True when showing the newest messages (or gliding to them) */
		isAtBottom() {
			return maxScroll() - (frame ? target : element.scrollTop) < 8;
		},
	};
}
