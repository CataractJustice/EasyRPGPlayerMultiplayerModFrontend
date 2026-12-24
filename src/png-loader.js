const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) {
			c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
		}
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(bytes) {
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) {
		crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function readUint32BE(bytes, offset) {
	return (
		(bytes[offset] << 24) |
		(bytes[offset + 1] << 16) |
		(bytes[offset + 2] << 8) |
		bytes[offset + 3]
	) >>> 0;
}

function writeUint32BE(bytes, offset, value) {
	bytes[offset] = (value >>> 24) & 0xff;
	bytes[offset + 1] = (value >>> 16) & 0xff;
	bytes[offset + 2] = (value >>> 8) & 0xff;
	bytes[offset + 3] = value & 0xff;
}

function isPngSignature(bytes) {
	if (bytes.length < PNG_SIGNATURE.length) return false;
	for (let i = 0; i < PNG_SIGNATURE.length; i++) {
		if (bytes[i] !== PNG_SIGNATURE[i]) return false;
	}
	return true;
}

const TRNS_TRANSPARENT_ZERO_CHUNK = (() => {
	const chunk = new Uint8Array(13);
	chunk[3] = 1;
	chunk[4] = 0x74; // 't'
	chunk[5] = 0x52; // 'R'
	chunk[6] = 0x4e; // 'N'
	chunk[7] = 0x53; // 'S'
	chunk[8] = 0;
	writeUint32BE(chunk, 9, crc32(chunk.subarray(4, 9)));
	return chunk;
})();

/**
 * For indexed-color PNGs (color type 3), ensures palette index 0 is transparent
 * by inserting or updating the tRNS chunk. Non-indexed PNGs are returned as-is.
 *
 * @param {Uint8Array} bytes
 * @returns {Uint8Array}
 */
export function makeIndexedPngIndex0Transparent(bytes) {
	if (!isPngSignature(bytes)) return bytes;

	let offset = PNG_SIGNATURE.length;
	let colorType = null;
	let plteEnd = -1;
	let plteCount = 0;
	let trnsOffset = -1;
	let trnsLength = 0;
	let trnsDataStart = -1;
	let trnsCrcEnd = -1;

	while (offset + 12 <= bytes.length) {
		const length = readUint32BE(bytes, offset);
		const dataStart = offset + 8;
		const dataEnd = dataStart + length;
		const crcEnd = dataEnd + 4;
		if (dataEnd < dataStart || crcEnd > bytes.length) return bytes;

		const type = String.fromCharCode(
			bytes[offset + 4],
			bytes[offset + 5],
			bytes[offset + 6],
			bytes[offset + 7]
		);

		if (type === "IHDR") {
			if (length < 13) return bytes;
			colorType = bytes[dataStart + 9];
			if (colorType !== 3) return bytes;
		} else if (type === "PLTE") {
			plteEnd = crcEnd;
			plteCount = Math.floor(length / 3);
		} else if (type === "tRNS") {
			trnsOffset = offset;
			trnsLength = length;
			trnsDataStart = dataStart;
			trnsCrcEnd = crcEnd;
			break;
		} else if (type === "IDAT" || type === "IEND") {
			break;
		}

		offset = crcEnd;
	}

	if (colorType !== 3) return bytes;

	if (trnsOffset !== -1) {
		if (trnsLength >= 1) {
			if (bytes[trnsDataStart] === 0) return bytes;
			const out = new Uint8Array(bytes);
			out[trnsDataStart] = 0;
			const crc = crc32(out.subarray(trnsDataStart - 4, trnsDataStart + trnsLength));
			writeUint32BE(out, trnsDataStart + trnsLength, crc);
			return out;
		}
		const out = new Uint8Array(bytes.length + 1);
		out.set(bytes.subarray(0, trnsOffset), 0);
		out.set(TRNS_TRANSPARENT_ZERO_CHUNK, trnsOffset);
		out.set(bytes.subarray(trnsCrcEnd), trnsOffset + TRNS_TRANSPARENT_ZERO_CHUNK.length);
		return out;
	}

	if (plteEnd !== -1 && plteCount >= 1) {
		const out = new Uint8Array(bytes.length + TRNS_TRANSPARENT_ZERO_CHUNK.length);
		out.set(bytes.subarray(0, plteEnd), 0);
		out.set(TRNS_TRANSPARENT_ZERO_CHUNK, plteEnd);
		out.set(bytes.subarray(plteEnd), plteEnd + TRNS_TRANSPARENT_ZERO_CHUNK.length);
		return out;
	}

	return bytes;
}

function loadImageFromBytes(bytes, mimeType = "image/png") {
	return new Promise((resolve, reject) => {
		const blob = new Blob([bytes], { type: mimeType });
		const objectUrl = URL.createObjectURL(blob);
		const image = new Image();
		image.onload = () => {
			URL.revokeObjectURL(objectUrl);
			resolve(image);
		};
		image.onerror = (error) => {
			URL.revokeObjectURL(objectUrl);
			reject(error);
		};
		image.src = objectUrl;
	});
}

const inFlight = new Map();

/**
 * Load a PNG image into an HTMLImageElement, treating palette index 0 as
 * transparent for indexed-color (color type 3) PNGs.
 *
 * @param {string} url
 * @returns {Promise<HTMLImageElement>}
 */
export function loadPNG(url) {
	let promise = inFlight.get(url);
	if (!promise) {
		promise = (async () => {
			const response = await fetch(url);
			if (!response.ok) {
				throw new Error(`Failed to load PNG: ${response.status}`);
			}
			const bytes = new Uint8Array(await response.arrayBuffer());
			const patched = makeIndexedPngIndex0Transparent(bytes);
			return loadImageFromBytes(patched, "image/png");
		})().finally(() => {
			inFlight.delete(url);
		});
		inFlight.set(url, promise);
	}
	return promise;
}
