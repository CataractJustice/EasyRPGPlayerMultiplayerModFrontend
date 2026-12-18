import { t } from "./i18n.js";
import {
	PFP_MAX_RAW_FILE_BYTES,
	PFP_DEFAULT_MAX_BYTES,
	PFP_DEFAULT_MAX_DIMENSION,
	getPfpLimits,
	uploadPfp,
} from "./api-pfp.js";

const STAGE_SIZE = 280;
const SIZE_OPTIONS = [128, 256, 512];

function formatKb(bytes) {
	return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function canvasToBlob(canvas, type, quality) {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), type, quality);
	});
}

async function exportCroppedBlob(canvas, maxBytes) {
	const attempts = [
		["image/webp", 0.92],
		["image/webp", 0.8],
		["image/webp", 0.65],
		["image/jpeg", 0.85],
		["image/jpeg", 0.7],
		["image/png", undefined],
	];

	let lastBlob = null;
	for (const [type, quality] of attempts) {
		const blob = await canvasToBlob(canvas, type, quality);
		if (!blob) continue;
		lastBlob = blob;
		if (blob.size <= maxBytes) {
			return blob;
		}
	}
	return lastBlob;
}

function createEditorDialog() {
	let dialog = document.getElementById("pfp-editor-dialog");
	if (dialog) return dialog;

	dialog = document.createElement("dialog");
	dialog.id = "pfp-editor-dialog";
	dialog.className = "account-dialog pfp-editor-dialog";
	dialog.setAttribute("aria-labelledby", "pfp-editor-title");

	dialog.innerHTML = `
		<div class="account-dialog__content">
			<header class="account-dialog__header">
				<h2 id="pfp-editor-title"></h2>
				<button type="button" class="account-dialog__close" id="pfp-editor-close">&times;</button>
			</header>
			<div class="pfp-editor-body">
				<div class="pfp-editor-stage" id="pfp-editor-stage">
					<canvas class="pfp-editor-canvas" id="pfp-editor-canvas" width="${STAGE_SIZE}" height="${STAGE_SIZE}"></canvas>
					<div class="pfp-editor-circle-mask" aria-hidden="true"></div>
				</div>
				<p class="pfp-editor-hint" id="pfp-editor-hint"></p>
				<div class="pfp-editor-controls">
					<div class="pfp-editor-control-row">
						<label class="pfp-editor-label" for="pfp-editor-zoom" id="pfp-editor-zoom-label"></label>
						<input type="range" id="pfp-editor-zoom" class="pfp-editor-range" min="1" max="4" step="0.01" value="1">
						<button type="button" id="pfp-editor-reset" class="btn btn--secondary pfp-editor-reset-btn"></button>
					</div>
					<div class="pfp-editor-control-row">
						<label class="pfp-editor-label" for="pfp-editor-size" id="pfp-editor-size-label"></label>
						<select id="pfp-editor-size" class="pfp-editor-select"></select>
					</div>
				</div>
				<p class="pfp-editor-estimate" id="pfp-editor-estimate"></p>
				<p class="form-error" id="pfp-editor-error" role="alert" aria-live="assertive"></p>
			</div>
			<div class="account-dialog__actions">
				<button type="button" class="btn btn--secondary" id="pfp-editor-cancel"></button>
				<button type="button" class="btn btn--primary" id="pfp-editor-upload"></button>
			</div>
		</div>
	`;

	document.body.appendChild(dialog);
	return dialog;
}

function loadImageFromFile(file) {
	return new Promise((resolve, reject) => {
		const url = URL.createObjectURL(file);
		const img = new Image();
		img.onload = () => resolve({ img, url });
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error(t("pfp.error.invalidImage")));
		};
		img.src = url;
	});
}

/**
 * Open the circular crop/size editor dialog for a selected image file.
 *
 * @param {Object} options
 * @param {File} options.file
 * @param {number} [options.maxBytes]
 * @param {number} [options.maxDimension]
 * @param {(pfpUrl: string|null) => void} [options.onSuccess]
 * @param {(message: string) => void} [options.onError]
 */
export async function openPfpEditor({ file, maxBytes, maxDimension, onSuccess, onError }) {
	if (!file) return;

	if (file.size > PFP_MAX_RAW_FILE_BYTES) {
		const msg = t("pfp.error.rawTooLarge", { maxMb: Math.round(PFP_MAX_RAW_FILE_BYTES / (1024 * 1024)) });
		onError?.(msg);
		return;
	}

	const limits = (maxBytes && maxDimension)
		? { maxBytes, maxDimension }
		: await getPfpLimits();
	const effectiveMaxBytes = limits.maxBytes || PFP_DEFAULT_MAX_BYTES;
	const effectiveMaxDim = limits.maxDimension || PFP_DEFAULT_MAX_DIMENSION;

	let loaded;
	try {
		loaded = await loadImageFromFile(file);
	} catch (err) {
		onError?.(err.message);
		return;
	}

	const { img, url } = loaded;
	const dialog = createEditorDialog();

	const titleEl = document.getElementById("pfp-editor-title");
	const closeBtn = document.getElementById("pfp-editor-close");
	const stageEl = document.getElementById("pfp-editor-stage");
	const canvas = document.getElementById("pfp-editor-canvas");
	const hintEl = document.getElementById("pfp-editor-hint");
	const zoomLabel = document.getElementById("pfp-editor-zoom-label");
	const zoomInput = document.getElementById("pfp-editor-zoom");
	const resetBtn = document.getElementById("pfp-editor-reset");
	const sizeLabel = document.getElementById("pfp-editor-size-label");
	const sizeSelect = document.getElementById("pfp-editor-size");
	const estimateEl = document.getElementById("pfp-editor-estimate");
	const errorEl = document.getElementById("pfp-editor-error");
	const cancelBtn = document.getElementById("pfp-editor-cancel");
	const uploadBtn = document.getElementById("pfp-editor-upload");

	titleEl.textContent = t("pfp.editor.title");
	closeBtn.setAttribute("aria-label", t("account.close"));
	hintEl.textContent = t("pfp.editor.hint");
	zoomLabel.textContent = t("pfp.editor.zoom");
	resetBtn.textContent = t("pfp.editor.reset");
	sizeLabel.textContent = t("pfp.editor.outputSize");
	cancelBtn.textContent = t("pfp.editor.cancel");
	uploadBtn.textContent = t("pfp.editor.upload");
	errorEl.textContent = "";

	const availableSizes = SIZE_OPTIONS.filter((s) => s <= effectiveMaxDim);
	if (availableSizes.length === 0) availableSizes.push(effectiveMaxDim);
	sizeSelect.replaceChildren();
	for (const size of availableSizes) {
		const opt = document.createElement("option");
		opt.value = String(size);
		opt.textContent = `${size} × ${size} px`;
		if (size === 256 || (availableSizes.length === 1)) {
			opt.selected = true;
		}
		sizeSelect.appendChild(opt);
	}
	if (!sizeSelect.value) {
		sizeSelect.value = String(availableSizes[availableSizes.length - 1]);
	}

	const ctx = canvas.getContext("2d");
	const baseScale = STAGE_SIZE / Math.min(img.naturalWidth, img.naturalHeight);
	let zoom = 1;
	let offsetX = 0;
	let offsetY = 0;
	let dragging = false;
	let dragStartX = 0;
	let dragStartY = 0;
	let dragOriginX = 0;
	let dragOriginY = 0;
	let estimateTimer = null;

	zoomInput.value = "1";

	function getDrawMetrics() {
		const drawW = img.naturalWidth * baseScale * zoom;
		const drawH = img.naturalHeight * baseScale * zoom;
		const maxOffsetX = Math.max(0, (drawW - STAGE_SIZE) / 2);
		const maxOffsetY = Math.max(0, (drawH - STAGE_SIZE) / 2);
		offsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, offsetX));
		offsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, offsetY));
		const topLeftX = (STAGE_SIZE - drawW) / 2 + offsetX;
		const topLeftY = (STAGE_SIZE - drawH) / 2 + offsetY;
		return { drawW, drawH, topLeftX, topLeftY };
	}

	function renderStage() {
		const { drawW, drawH, topLeftX, topLeftY } = getDrawMetrics();
		ctx.clearRect(0, 0, STAGE_SIZE, STAGE_SIZE);
		ctx.drawImage(img, topLeftX, topLeftY, drawW, drawH);
	}

	function buildExportCanvas() {
		const outputSize = Number(sizeSelect.value) || 256;
		const outCanvas = document.createElement("canvas");
		outCanvas.width = outputSize;
		outCanvas.height = outputSize;
		const outCtx = outCanvas.getContext("2d");
		const { drawW, drawH, topLeftX, topLeftY } = getDrawMetrics();
		const ratio = outputSize / STAGE_SIZE;
		outCtx.drawImage(img, topLeftX * ratio, topLeftY * ratio, drawW * ratio, drawH * ratio);
		return outCanvas;
	}

	async function updateEstimate() {
		const outCanvas = buildExportCanvas();
		const blob = await exportCroppedBlob(outCanvas, effectiveMaxBytes);
		if (!blob) {
			estimateEl.textContent = "";
			return;
		}
		estimateEl.textContent = t("pfp.editor.sizeInfo", {
			size: formatKb(blob.size),
			max: formatKb(effectiveMaxBytes),
		});
		estimateEl.classList.toggle("pfp-editor-estimate--over", blob.size > effectiveMaxBytes);
	}

	function scheduleEstimate() {
		clearTimeout(estimateTimer);
		estimateTimer = setTimeout(updateEstimate, 150);
	}

	function onPointerDown(e) {
		dragging = true;
		dragStartX = e.clientX;
		dragStartY = e.clientY;
		dragOriginX = offsetX;
		dragOriginY = offsetY;
		stageEl.setPointerCapture?.(e.pointerId);
	}

	function onPointerMove(e) {
		if (!dragging) return;
		offsetX = dragOriginX + (e.clientX - dragStartX);
		offsetY = dragOriginY + (e.clientY - dragStartY);
		renderStage();
	}

	function onPointerUp(e) {
		if (!dragging) return;
		dragging = false;
		stageEl.releasePointerCapture?.(e.pointerId);
		scheduleEstimate();
	}

	function onWheel(e) {
		e.preventDefault();
		const delta = e.deltaY < 0 ? 0.1 : -0.1;
		zoom = Math.max(1, Math.min(4, zoom + delta));
		zoomInput.value = zoom.toFixed(2);
		renderStage();
		scheduleEstimate();
	}

	function onZoomInput() {
		zoom = Math.max(1, Math.min(4, Number(zoomInput.value) || 1));
		renderStage();
		scheduleEstimate();
	}

	function onReset() {
		zoom = 1;
		offsetX = 0;
		offsetY = 0;
		zoomInput.value = "1";
		renderStage();
		scheduleEstimate();
	}

	function cleanup() {
		clearTimeout(estimateTimer);
		URL.revokeObjectURL(url);
		stageEl.removeEventListener("pointerdown", onPointerDown);
		stageEl.removeEventListener("pointermove", onPointerMove);
		stageEl.removeEventListener("pointerup", onPointerUp);
		stageEl.removeEventListener("pointercancel", onPointerUp);
		stageEl.removeEventListener("wheel", onWheel);
		zoomInput.removeEventListener("input", onZoomInput);
		resetBtn.removeEventListener("click", onReset);
		sizeSelect.removeEventListener("change", scheduleEstimate);
		cancelBtn.removeEventListener("click", onCancel);
		closeBtn.removeEventListener("click", onCancel);
		uploadBtn.removeEventListener("click", onUpload);
		dialog.removeEventListener("close", cleanup);
	}

	function onCancel() {
		dialog.close();
	}

	async function onUpload() {
		errorEl.textContent = "";
		uploadBtn.disabled = true;
		uploadBtn.textContent = t("pfp.editor.uploading");
		try {
			const outCanvas = buildExportCanvas();
			const blob = await exportCroppedBlob(outCanvas, effectiveMaxBytes);
			if (!blob || blob.size > effectiveMaxBytes) {
				errorEl.textContent = t("pfp.error.tooLarge", { max: formatKb(effectiveMaxBytes) });
				return;
			}
			const result = await uploadPfp(blob);
			if (!result.ok) {
				errorEl.textContent = result.error || t("pfp.error.uploadFailed");
				return;
			}
			dialog.close();
			onSuccess?.(result.pfpUrl);
		} catch (err) {
			errorEl.textContent = err.message || t("pfp.error.uploadFailed");
		} finally {
			uploadBtn.disabled = false;
			uploadBtn.textContent = t("pfp.editor.upload");
		}
	}

	stageEl.addEventListener("pointerdown", onPointerDown);
	stageEl.addEventListener("pointermove", onPointerMove);
	stageEl.addEventListener("pointerup", onPointerUp);
	stageEl.addEventListener("pointercancel", onPointerUp);
	stageEl.addEventListener("wheel", onWheel, { passive: false });
	zoomInput.addEventListener("input", onZoomInput);
	resetBtn.addEventListener("click", onReset);
	sizeSelect.addEventListener("change", scheduleEstimate);
	cancelBtn.addEventListener("click", onCancel);
	closeBtn.addEventListener("click", onCancel);
	uploadBtn.addEventListener("click", onUpload);
	dialog.addEventListener("close", cleanup);

	renderStage();
	updateEstimate();
	dialog.showModal();
}

/**
 * Trigger a file picker and open the profile picture editor.
 */
export function pickAndEditPfp({ onSuccess, onError } = {}) {
	const input = document.createElement("input");
	input.type = "file";
	input.accept = "image/png,image/jpeg,image/webp,image/gif";
	input.addEventListener("change", () => {
		const file = input.files?.[0];
		if (file) {
			openPfpEditor({ file, onSuccess, onError });
		}
	});
	input.click();
}
