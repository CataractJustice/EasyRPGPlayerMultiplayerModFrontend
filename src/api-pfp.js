import { getApiBaseUrl } from "./config.js";

export const PFP_MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB source file limit
export const PFP_DEFAULT_MAX_BYTES = 512 * 1024; // 512 KB uploaded image limit
export const PFP_DEFAULT_MAX_DIMENSION = 512;

export function resolvePfpUrl(pfpUrl) {
	if (!pfpUrl) return null;
	if (/^https?:\/\//i.test(pfpUrl)) return pfpUrl;
	const base = getApiBaseUrl();
	if (!base || base === "/") {
		return pfpUrl;
	}
	return `${base.replace(/\/$/, "")}${pfpUrl.startsWith("/") ? "" : "/"}${pfpUrl}`;
}

export async function getPfpLimits() {
	try {
		const response = await fetch(`${getApiBaseUrl()}/api/account/pfp/limits`, {
			credentials: "include",
		});
		if (!response.ok) {
			return { maxBytes: PFP_DEFAULT_MAX_BYTES, maxDimension: PFP_DEFAULT_MAX_DIMENSION };
		}
		const data = await response.json();
		return {
			maxBytes: Number(data.maxBytes) || PFP_DEFAULT_MAX_BYTES,
			maxDimension: Number(data.maxDimension) || PFP_DEFAULT_MAX_DIMENSION,
		};
	} catch (_) {
		return { maxBytes: PFP_DEFAULT_MAX_BYTES, maxDimension: PFP_DEFAULT_MAX_DIMENSION };
	}
}

export async function uploadPfp(blob) {
	const response = await fetch(`${getApiBaseUrl()}/api/account/pfp`, {
		method: "PUT",
		credentials: "include",
		headers: {
			"Content-Type": blob.type || "image/png",
		},
		body: blob,
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		return { ok: false, error: data.error || `Upload failed (${response.status})` };
	}
	return { ok: true, pfpUrl: data.pfpUrl || null };
}

export async function deletePfp() {
	const response = await fetch(`${getApiBaseUrl()}/api/account/pfp`, {
		method: "DELETE",
		credentials: "include",
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		return { ok: false, error: data.error || `Delete failed (${response.status})` };
	}
	return { ok: true, pfpUrl: null };
}
