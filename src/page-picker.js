import { fetchGameList } from "./api-games.js";
import { fetchPlayerCountHistory, fetchPlayerCounts } from "./api-players.js";
import { PLAYER_COUNT_REFRESH_MS } from "./config.js";
import { initI18n, t } from "./i18n.js";
import { setupLanguageSelector } from "./language-selector.js";
import {
	findNearestGraphPoint,
	formatTooltipTimestamp,
	renderPlayerCountGraph
} from "./player-count-graph.js";

/**
 * Entry point for the game selection page.
 *
 * Renders the game cards and refreshes player counts.
 */
export async function initPickerPage() {
	await initI18n();
	setupLanguageSelector();
	
	const pickerMain = document.getElementById("picker-main");
	const pickerList = document.getElementById("picker-list");
	const totalPlayersElement = document.getElementById("total-players");
	const errorElement = document.getElementById("picker-error");
	const graphSvg = document.getElementById("player-graph-svg");
	const graphContainer = document.getElementById("player-graph-container");
	const graphTooltip = document.getElementById("player-graph-tooltip");
	const graphEmpty = document.getElementById("player-graph-empty");
	const graphLegendAvg = document.getElementById("player-graph-legend-avg");
	const graphAvg = document.getElementById("player-graph-avg");
	const graphToggle = document.getElementById("player-graph-toggle");
	const graphPanel = document.getElementById("player-graph-panel");
	const periodContainer = document.getElementById("player-graph-periods");

	if (!pickerMain || !pickerList) {
		return;
	}

	let selectedPeriod = "24h";
	let isGraphOpen = false;
	let currentGraphModel = null;

	function showError(message) {
		errorElement.textContent = message;
	}

	function clearError() {
		errorElement.textContent = "";
	}

	function buildGameUrl(gameId) {
		return `/${encodeURIComponent(gameId)}/`;
	}

	function formatPlayerCount(count) {
		if (typeof count !== "number") return t("picker.players");
		if (count === 0) return t("picker.noPlayersOnline");
		if (count === 1) return t("picker.onePlayerOnline");
		return t("picker.playersOnline", { count });
	}

	function renderGameCard(game) {
		const card = document.createElement("a");
		card.className = "picker-card";
		card.href = buildGameUrl(game.id);
		card.setAttribute("role", "listitem");

		const title = document.createElement("h3");
		title.className = "picker-card-title";
		title.textContent = game.title || game.id;

		const count = document.createElement("div");
		count.className = "picker-card-count";
		count.textContent = formatPlayerCount(game.count);

		card.append(title, count);

		if (game.description) {
			const desc = document.createElement("p");
			desc.className = "picker-card-description";
			desc.textContent = game.description;
			card.appendChild(desc);
		}

		return card;
	}

	function render(counts, games) {
		clearError();

		totalPlayersElement.textContent =
			typeof counts.total === "number" ? String(counts.total) : "—";

		pickerList.replaceChildren();

		if (games.length === 0) {
			showError(t("picker.noGames"));
			return;
		}

		for (const game of games) {
			const count =
				counts.games && typeof counts.games[game.id] === "number"
					? counts.games[game.id]
					: 0;

			pickerList.appendChild(renderGameCard({
				id: game.id,
				title: game.title,
				description: game.description,
				count
			}));
		}
	}

	function hideTooltip() {
		if (graphTooltip) {
			graphTooltip.hidden = true;
		}
		const hoverGroup = graphSvg?.querySelector(".picker-graph-hover");
		if (hoverGroup) {
			hoverGroup.setAttribute("visibility", "hidden");
		}
	}

	function showTooltipForPoint(point) {
		if (!graphTooltip || !graphContainer || !graphSvg || !currentGraphModel?.hasData || !point) {
			hideTooltip();
			return;
		}

		const hoverGroup = graphSvg.querySelector(".picker-graph-hover");
		if (hoverGroup) {
			hoverGroup.setAttribute("visibility", "visible");
			const line = hoverGroup.querySelector(".picker-graph-hover-line");
			if (line) {
				line.setAttribute("x1", String(point.x));
				line.setAttribute("x2", String(point.x));
			}
			const countDot = hoverGroup.querySelector(".picker-graph-hover-dot--count");
			if (countDot) {
				countDot.setAttribute("cx", String(point.x));
				countDot.setAttribute("cy", String(point.yCount));
			}
			const avgDot = hoverGroup.querySelector(".picker-graph-hover-dot--avg");
			if (avgDot && point.yAvg !== null) {
				avgDot.setAttribute("cx", String(point.x));
				avgDot.setAttribute("cy", String(point.yAvg));
			}
		}

		const timeEl = document.createElement("div");
		timeEl.className = "picker-graph-tooltip-time";
		timeEl.textContent = formatTooltipTimestamp(point.t, selectedPeriod);

		const playersEl = document.createElement("div");
		playersEl.className = "picker-graph-tooltip-row";
		playersEl.textContent = `${t("picker.graph.legendPlayers")}: ${point.count}`;

		const children = [timeEl, playersEl];
		if (typeof point.avg === "number") {
			const avgEl = document.createElement("div");
			avgEl.className = "picker-graph-tooltip-row picker-graph-tooltip-row--avg";
			avgEl.textContent = `${t("picker.graph.legendAverage")}: ${point.avg}`;
			children.push(avgEl);
		}

		graphTooltip.replaceChildren(...children);
		graphTooltip.hidden = false;

		const containerRect = graphContainer.getBoundingClientRect();
		const tooltipWidth = graphTooltip.offsetWidth;
		const pxX = (point.x / currentGraphModel.width) * containerRect.width;
		const clampedLeft = Math.max(
			0,
			Math.min(containerRect.width - tooltipWidth, pxX - tooltipWidth / 2)
		);
		graphTooltip.style.left = `${clampedLeft}px`;
	}

	function renderHistory(history) {
		if (!graphSvg) return;
		hideTooltip();
		currentGraphModel = renderPlayerCountGraph(graphSvg, history, selectedPeriod);
		if (graphEmpty) {
			graphEmpty.hidden = currentGraphModel.hasData;
		}
		if (graphLegendAvg) {
			graphLegendAvg.hidden = !currentGraphModel.hasAverage;
		}
		if (graphAvg) {
			graphAvg.textContent = currentGraphModel.hasData &&
				currentGraphModel.hasAverage &&
				typeof history?.average === "number"
				? `(${history.average.toFixed(1)})`
				: "";
		}
	}

	async function refreshHistory() {
		try {
			const history = await fetchPlayerCountHistory(selectedPeriod);
			renderHistory(history);
		} catch (_) {
			renderHistory({ period: selectedPeriod, average: 0, points: [] });
		}
	}

	function setGraphOpen(open) {
		isGraphOpen = open;
		if (!open) {
			hideTooltip();
		}
		if (graphPanel) {
			graphPanel.classList.toggle("is-open", open);
			graphPanel.inert = !open;
			graphPanel.closest(".picker-summary-item")?.classList.toggle("is-open", open);
		}
		if (graphToggle) {
			graphToggle.setAttribute("aria-expanded", String(open));
			const label = t(open ? "picker.graph.toggleClose" : "picker.graph.toggleOpen");
			graphToggle.setAttribute("aria-label", label);
			graphToggle.setAttribute("title", label);
		}
	}

	if (graphToggle) {
		graphToggle.addEventListener("click", () => {
			setGraphOpen(!isGraphOpen);
			if (isGraphOpen) {
				refreshHistory();
			}
		});
	}

	if (graphSvg) {
		graphSvg.addEventListener("pointermove", (event) => {
			if (!currentGraphModel?.hasData) return;
			const rect = graphSvg.getBoundingClientRect();
			if (rect.width <= 0) return;
			const svgX = ((event.clientX - rect.left) / rect.width) * currentGraphModel.width;
			const nearest = findNearestGraphPoint(currentGraphModel, svgX);
			showTooltipForPoint(nearest);
		});
		graphSvg.addEventListener("pointerleave", hideTooltip);
	}

	if (periodContainer) {
		periodContainer.addEventListener("click", (event) => {
			const button = event.target.closest(".picker-graph-period");
			if (!button) return;
			const period = button.dataset.period;
			if (!period || period === selectedPeriod) return;
			selectedPeriod = period;
			for (const btn of periodContainer.querySelectorAll(".picker-graph-period")) {
				const isActive = btn.dataset.period === selectedPeriod;
				btn.classList.toggle("active", isActive);
				btn.setAttribute("aria-pressed", String(isActive));
			}
			refreshHistory();
		});
	}

	async function refresh() {
		try {
			const [games, counts, history] = await Promise.all([
				fetchGameList(),
				fetchPlayerCounts().catch(() => ({ total: 0, games: {} })),
				isGraphOpen
					? fetchPlayerCountHistory(selectedPeriod).catch(() => ({ period: selectedPeriod, average: 0, points: [] }))
					: Promise.resolve(null)
			]);
			render(counts, games);
			if (history) {
				renderHistory(history);
			}
		} catch (err) {
			showError(t("picker.loadFailed", { message: err.message }));
		}
	}

	refresh();
	setInterval(refresh, PLAYER_COUNT_REFRESH_MS);
}
