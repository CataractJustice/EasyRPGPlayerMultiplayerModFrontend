/**
 * Decode a paletted (8 bit or less) PNG the way RPG Maker / EasyRPG do:
 * palette index 0 is the transparent colour, every other index is opaque.
 *
 * Browsers ignore that rule. A paletted PNG without a tRNS chunk is shown with
 * index 0 as a solid colour, which is the "fake transparency" in many system
 * graphics. The engine itself (image_png.cpp, ReadPalettedData) applies the
 * rule whatever the tRNS chunk says, so this does the same.
 *
 * Only what RPG Maker produces is handled: colour type 3, not interlaced.
 * Anything else returns null and the caller falls back to the browser decoder.
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

async function inflate(bytes) {
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

function readUint32(bytes, offset) {
	return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function paeth(a, b, c) {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	if (pa <= pb && pa <= pc) return a;
	return pb <= pc ? b : c;
}

/**
 * @param {Uint8Array} bytes the PNG file
 * @returns {Promise<{width:number,height:number,data:Uint8ClampedArray}|null>} RGBA pixels
 */
export async function readPalettedPNG(bytes) {
	if (bytes.length < 33 || SIGNATURE.some((value, i) => bytes[i] !== value)) {
		return null;
	}

	let header = null;
	let palette = null;
	const idat = [];
	for (let offset = 8; offset + 8 <= bytes.length;) {
		const length = readUint32(bytes, offset);
		const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
		const body = bytes.subarray(offset + 8, offset + 8 + length);
		if (type === "IHDR") {
			header = {
				width: readUint32(body, 0),
				height: readUint32(body, 4),
				bitDepth: body[8],
				colorType: body[9],
				interlace: body[12],
			};
		} else if (type === "PLTE") {
			palette = body;
		} else if (type === "IDAT") {
			idat.push(body);
		} else if (type === "IEND") {
			break;
		}
		offset += 12 + length;
	}

	if (!header || !palette || header.colorType !== 3 || header.interlace !== 0
		|| ![1, 2, 4, 8].includes(header.bitDepth) || !header.width || !header.height) {
		return null;
	}

	const { width, height, bitDepth } = header;
	const joined = new Uint8Array(idat.reduce((sum, chunk) => sum + chunk.length, 0));
	let at = 0;
	for (const chunk of idat) {
		joined.set(chunk, at);
		at += chunk.length;
	}
	const raw = await inflate(joined);

	// Undo the per scanline filters (paletted data: one byte per filter unit)
	const rowBytes = Math.ceil((width * bitDepth) / 8);
	if (raw.length < (rowBytes + 1) * height) return null;
	const rows = new Uint8Array(rowBytes * height);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (rowBytes + 1)];
		const source = y * (rowBytes + 1) + 1;
		const out = y * rowBytes;
		for (let i = 0; i < rowBytes; i++) {
			const left = i > 0 ? rows[out + i - 1] : 0;
			const up = y > 0 ? rows[out - rowBytes + i] : 0;
			const upLeft = i > 0 && y > 0 ? rows[out - rowBytes + i - 1] : 0;
			let value = raw[source + i];
			if (filter === 1) value += left;
			else if (filter === 2) value += up;
			else if (filter === 3) value += (left + up) >> 1;
			else if (filter === 4) value += paeth(left, up, upLeft);
			else if (filter !== 0) return null;
			rows[out + i] = value & 255;
		}
	}

	const data = new Uint8ClampedArray(width * height * 4);
	const mask = (1 << bitDepth) - 1;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const bit = x * bitDepth;
			const index = (rows[y * rowBytes + (bit >> 3)] >> (8 - bitDepth - (bit & 7))) & mask;
			const i = (y * width + x) * 4;
			data[i] = palette[index * 3] ?? 0;
			data[i + 1] = palette[index * 3 + 1] ?? 0;
			data[i + 2] = palette[index * 3 + 2] ?? 0;
			data[i + 3] = index === 0 ? 0 : 255;
		}
	}
	return { width, height, data };
}
