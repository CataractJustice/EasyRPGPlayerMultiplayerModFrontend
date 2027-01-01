/**
 * Smooth scrolling for a scrollable element (the chat message log).
 *
 * Mouse wheel notches and scrollBy()/scrollToBottom() glide to their target
 * instead of jumping. Any movement we did not cause (trackpad native scroll,
 * scroll-bar drag, content loading that changes scrollHeight) resynchronizes
 * the animation instead of leaving a stale target behind, which is what made
 * the log jump when scrolling down.
 */

// Pixels per wheel "line" (Firefox reports lines instead of pixels)
const LINE_HEIGHT = 40;
// Pixel wheel steps larger than this are treated as discrete wheel notches and
// smoothed; smaller ones are left to the browser's native scrolling.
const SMOOTH_MIN_STEP = 40;
// Higher is faster: covers most of the way in about 0.15 seconds
const SPEED = 20;
// How far scrollTop may differ from our animation before we assume an external move
const RESYNC_THRESHOLD = 2;
const BOTTOM_FOLLOW_THRESHOLD = 80;

export function createSmoothScroller(element) {
	let target = 0;
	let position = 0;
	let frame = 0;
	let lastTime = 0;
	let driving = false;
	let followingBottom = false;

	const maxScroll = () => Math.max(0, element.scrollHeight - element.clientHeight);

	function stop() {
		if (frame) {
			cancelAnimationFrame(frame);
			frame = 0;
		}
		driving = false;
	}

	// Adopt whatever the element is currently showing as the new target.
	function resync() {
		position = element.scrollTop;
		target = element.scrollTop;
	}

	function step(time) {
		frame = 0;
		driving = false;
		const dt = Math.min(Math.max(time - lastTime, 0) / 1000, 0.1);
		lastTime = time;
		// Moved by something else meanwhile: stop gliding and follow the real
		// position instead of sliding toward a stale target (which caused jumps).
		if (Math.abs(element.scrollTop - position) > RESYNC_THRESHOLD) {
			resync();
			return;
		}
		target = followingBottom ? maxScroll() : Math.min(target, maxScroll());
		position += (target - position) * (1 - Math.exp(-dt * SPEED));
		if (Math.abs(target - position) < 0.5) {
			position = target;
		}
		element.scrollTop = position;
		if (position !== target) {
			driving = true;
			frame = requestAnimationFrame(step);
		}
	}

	function setTarget(value) {
		if (!frame) {
			// Start from wherever the log is now
			position = element.scrollTop;
			lastTime = performance.now();
		}
		target = Math.max(0, Math.min(maxScroll(), value));
		if (!frame && target !== position) {
			driving = true;
			frame = requestAnimationFrame(step);
		}
	}

	function scrollTo(value) {
		followingBottom = false;
		setTarget(value);
	}

	function scrollBy(delta) {
		scrollTo((frame ? target : element.scrollTop) + delta);
	}

	function scrollToBottom() {
		followingBottom = true;
		if (frame) {
			stop();
		}
		target = position = maxScroll();
		element.scrollTop = position;
	}

	// Any scroll we did not initiate (native trackpad/scrollbar) invalidates our
	// animation so the next wheel event continues from the real position.
	function onScroll() {
		if (driving) return;
		if (Math.abs(element.scrollTop - position) > RESYNC_THRESHOLD) {
			followingBottom = false;
			resync();
		}
	}
	element.addEventListener("scroll", onScroll, { passive: true });

	if (typeof ResizeObserver === "function") {
		new ResizeObserver(() => {
			if (followingBottom) {
				scrollToBottom();
			}
		}).observe(element);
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
		}
		// Small steps come from trackpads: let the browser scroll natively and
		// resync so we never glide toward a stale position.
		if (Math.abs(delta) < SMOOTH_MIN_STEP) {
			followingBottom = false;
			if (frame) stop();
			resync();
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
		scrollToBottom,
		/** True when showing the newest messages (or gliding to them) */
		isAtBottom() {
			return maxScroll() - (frame ? target : element.scrollTop) <= BOTTOM_FOLLOW_THRESHOLD;
		},
	};
}