const SVG_NS = "http://www.w3.org/2000/svg";

const DEFAULT_WIDTH = 880;
const DEFAULT_HEIGHT = 140;
const DEFAULT_PADDING = { top: 12, right: 12, bottom: 22, left: 32 };

/**
 * Format a timestamp for the X axis based on the selected period.
 *
 * @param {number} timestampMs
 * @param {'2h'|'24h'|'1w'} period
 * @returns {string}
 */
export function formatAxisTimestamp(timestampMs, period) {
	const date = new Date(timestampMs);
	if (period === "1w") {
		const month = String(date.getMonth() + 1).padStart(2, "0");
		const day = String(date.getDate()).padStart(2, "0");
		return `${month}/${day}`;
	}
	const hours = String(date.getHours()).padStart(2, "0");
	const minutes = String(date.getMinutes()).padStart(2, "0");
	return `${hours}:${minutes}`;
}

/**
 * Format a timestamp for the hover tooltip.
 *
 * @param {number} timestampMs
 * @param {'2h'|'24h'|'1w'} period
 * @returns {string}
 */
export function formatTooltipTimestamp(timestampMs, period) {
	const date = new Date(timestampMs);
	if (period === "1w") {
		return date.toLocaleString(undefined, {
			weekday: "short",
			month: "numeric",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit"
		});
	}
	if (period === "24h") {
		return date.toLocaleString(undefined, {
			month: "numeric",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit"
		});
	}
	return date.toLocaleTimeString(undefined, {
		hour: "2-digit",
		minute: "2-digit"
	});
}

function computeNiceMax(rawMax) {
	if (!Number.isFinite(rawMax) || rawMax <= 1) return 2;
	if (rawMax <= 5) return Math.ceil(rawMax);
	const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
	const normalized = rawMax / magnitude;
	let niceNormalized = 10;
	if (normalized <= 1) niceNormalized = 1;
	else if (normalized <= 1.5) niceNormalized = 1.5;
	else if (normalized <= 2) niceNormalized = 2;
	else if (normalized <= 3) niceNormalized = 3;
	else if (normalized <= 5) niceNormalized = 5;
	else if (normalized <= 8) niceNormalized = 8;
	return Math.ceil(niceNormalized * magnitude);
}

/**
 * Build pure SVG path and axis geometry from player count history points.
 *
 * @param {Array<{t: number, count: number, avg?: number|null}>} points
 * @param {'2h'|'24h'|'1w'} period
 * @param {{width?: number, height?: number, padding?: {top: number, right: number, bottom: number, left: number}}} [options]
 */
export function buildGraphModel(points, period = "24h", options = {}) {
	const width = options.width ?? DEFAULT_WIDTH;
	const height = options.height ?? DEFAULT_HEIGHT;
	const padding = options.padding ?? DEFAULT_PADDING;

	if (!Array.isArray(points) || points.length === 0) {
		return {
			hasData: false,
			hasAverage: false,
			width,
			height,
			countPath: "",
			avgPath: "",
			areaPath: "",
			coords: [],
			yTicks: [],
			xTicks: [],
			maxVal: 0
		};
	}

	const plotWidth = Math.max(1, width - padding.left - padding.right);
	const plotHeight = Math.max(1, height - padding.top - padding.bottom);
	const baseY = padding.top + plotHeight;

	const hasAverage = points.some((p) => typeof p.avg === "number" && Number.isFinite(p.avg));

	let rawMax = 0;
	for (const point of points) {
		rawMax = Math.max(rawMax, Number(point.count) || 0);
		if (hasAverage && typeof point.avg === "number" && Number.isFinite(point.avg)) {
			rawMax = Math.max(rawMax, point.avg);
		}
	}
	const maxVal = computeNiceMax(rawMax);

	const minTime = points[0].t;
	const maxTime = points[points.length - 1].t;
	const timeSpan = maxTime - minTime;

	const toX = (t, index) => {
		if (points.length === 1) {
			return padding.left + plotWidth / 2;
		}
		if (timeSpan <= 0) {
			return padding.left + (index / (points.length - 1)) * plotWidth;
		}
		return padding.left + ((t - minTime) / timeSpan) * plotWidth;
	};

	const toY = (value) => {
		const clamped = Math.max(0, Number(value) || 0);
		return baseY - (clamped / maxVal) * plotHeight;
	};

	const coords = points.map((point, index) => {
		const avgVal = hasAverage && typeof point.avg === "number" && Number.isFinite(point.avg)
			? point.avg
			: null;
		return {
			t: point.t,
			count: Number(point.count) || 0,
			avg: avgVal,
			x: Number(toX(point.t, index).toFixed(2)),
			yCount: Number(toY(point.count).toFixed(2)),
			yAvg: avgVal !== null ? Number(toY(avgVal).toFixed(2)) : null
		};
	});

	let countPath;
	let avgPath = "";
	let areaPath;

	if (coords.length === 1) {
		const xLeft = padding.left;
		const xRight = padding.left + plotWidth;
		countPath = `M ${xLeft} ${coords[0].yCount} L ${xRight} ${coords[0].yCount}`;
		if (hasAverage && coords[0].yAvg !== null) {
			avgPath = `M ${xLeft} ${coords[0].yAvg} L ${xRight} ${coords[0].yAvg}`;
		}
		areaPath = `${countPath} L ${xRight} ${baseY} L ${xLeft} ${baseY} Z`;
	} else {
		countPath = coords
			.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.yCount}`)
			.join(" ");
		if (hasAverage) {
			avgPath = coords
				.filter((c) => c.yAvg !== null)
				.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.yAvg}`)
				.join(" ");
		}
		areaPath = `${countPath} L ${coords[coords.length - 1].x} ${baseY} L ${coords[0].x} ${baseY} Z`;
	}

	const yTicks = [0, Math.round(maxVal / 2), maxVal].map((value) => ({
		value,
		y: Number(toY(value).toFixed(2))
	}));

	const xTicks = points.length === 1
		? [{ label: formatAxisTimestamp(minTime, period), x: padding.left + plotWidth / 2, anchor: "middle" }]
		: [
			{ label: formatAxisTimestamp(minTime, period), x: padding.left, anchor: "start" },
			{ label: formatAxisTimestamp(minTime + timeSpan / 2, period), x: padding.left + plotWidth / 2, anchor: "middle" },
			{ label: formatAxisTimestamp(maxTime, period), x: padding.left + plotWidth, anchor: "end" }
		];

	return {
		hasData: true,
		hasAverage,
		width,
		height,
		padding,
		plotWidth,
		plotHeight,
		baseY,
		countPath,
		avgPath,
		areaPath,
		coords,
		yTicks,
		xTicks,
		maxVal
	};
}

/**
 * Find the nearest data point in the graph model for a given SVG X coordinate.
 *
 * @param {ReturnType<typeof buildGraphModel>} model
 * @param {number} svgX
 */
export function findNearestGraphPoint(model, svgX) {
	if (!model?.hasData || !Array.isArray(model.coords) || model.coords.length === 0) {
		return null;
	}
	let nearest = model.coords[0];
	let bestDist = Math.abs(nearest.x - svgX);
	for (let i = 1; i < model.coords.length; i += 1) {
		const candidate = model.coords[i];
		const dist = Math.abs(candidate.x - svgX);
		if (dist < bestDist) {
			bestDist = dist;
			nearest = candidate;
		}
	}
	return nearest;
}

function createSvgElement(tag, attrs = {}) {
	const el = document.createElementNS(SVG_NS, tag);
	for (const [key, value] of Object.entries(attrs)) {
		el.setAttribute(key, String(value));
	}
	return el;
}

/**
 * Render the player count graph into an SVG element and return the computed model.
 *
 * @param {SVGSVGElement} svg
 * @param {{period?: string, points?: Array}} history
 * @param {'2h'|'24h'|'1w'} period
 */
export function renderPlayerCountGraph(svg, history, period) {
	const points = Array.isArray(history?.points) ? history.points : [];
	const model = buildGraphModel(points, period);
	if (!svg) return model;

	svg.replaceChildren();

	if (!model.hasData) {
		return model;
	}

	svg.setAttribute("viewBox", `0 0 ${model.width} ${model.height}`);

	const gridGroup = createSvgElement("g", { class: "picker-graph-grid" });
	for (const tick of model.yTicks) {
		gridGroup.appendChild(createSvgElement("line", {
			x1: model.padding.left,
			y1: tick.y,
			x2: model.padding.left + model.plotWidth,
			y2: tick.y
		}));
	}

	const area = createSvgElement("path", {
		class: "picker-graph-area",
		d: model.areaPath
	});

	const countLine = createSvgElement("path", {
		class: "picker-graph-line-count",
		d: model.countPath
	});

	const axesGroup = createSvgElement("g", { class: "picker-graph-axes" });
	for (const tick of model.yTicks) {
		const label = createSvgElement("text", {
			class: "picker-graph-label",
			x: model.padding.left - 4,
			y: tick.y + 3,
			"text-anchor": "end"
		});
		label.textContent = String(tick.value);
		axesGroup.appendChild(label);
	}

	for (const tick of model.xTicks) {
		const label = createSvgElement("text", {
			class: "picker-graph-label",
			x: tick.x,
			y: model.height - 4,
			"text-anchor": tick.anchor
		});
		label.textContent = tick.label;
		axesGroup.appendChild(label);
	}

	const hoverGroup = createSvgElement("g", { class: "picker-graph-hover" });
	hoverGroup.setAttribute("visibility", "hidden");
	hoverGroup.appendChild(createSvgElement("line", {
		class: "picker-graph-hover-line",
		x1: 0,
		y1: model.padding.top,
		x2: 0,
		y2: model.baseY
	}));
	if (model.hasAverage) {
		hoverGroup.appendChild(createSvgElement("circle", {
			class: "picker-graph-hover-dot picker-graph-hover-dot--avg",
			cx: 0,
			cy: 0,
			r: 3
		}));
	}
	hoverGroup.appendChild(createSvgElement("circle", {
		class: "picker-graph-hover-dot picker-graph-hover-dot--count",
		cx: 0,
		cy: 0,
		r: 3.5
	}));

	if (model.hasAverage && model.avgPath) {
		const avgLine = createSvgElement("path", {
			class: "picker-graph-line-avg",
			d: model.avgPath
		});
		svg.append(gridGroup, area, avgLine, countLine, axesGroup, hoverGroup);
	} else {
		svg.append(gridGroup, area, countLine, axesGroup, hoverGroup);
	}

	return model;
}
