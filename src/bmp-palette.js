/**
 * Decode a paletted (4 or 8 bit, uncompressed) BMP the way EasyRPG does
 * (image_bmp.cpp): palette index 0 is the transparent colour, every other
 * index is opaque. Browsers show index 0 as a solid colour.
 *
 * Anything else returns null and the caller falls back to the browser decoder.
 *
 * @param {Uint8Array} bytes the BMP file
 * @returns {{width:number,height:number,data:Uint8ClampedArray}|null} RGBA pixels
 */
export function readPalettedBMP(bytes) {
	if (bytes.length < 64 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
		return null;
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const bitsOffset = view.getUint32(10, true);
	const headerSize = view.getUint32(14, true);
	let width, height, planes, depth, compression = 0, colors, entrySize;
	if (headerSize === 12) {
		width = view.getUint16(18, true);
		height = view.getInt16(20, true);
		planes = view.getUint16(22, true);
		depth = view.getUint16(24, true);
		colors = 1 << depth;
		entrySize = 3;
	} else {
		width = view.getInt32(18, true);
		height = view.getInt32(22, true);
		planes = view.getUint16(26, true);
		depth = view.getUint16(28, true);
		compression = view.getUint32(30, true);
		colors = Math.min(256, view.getUint32(46, true)) || (1 << depth);
		entrySize = 4;
	}
	if (planes !== 1 || (depth !== 4 && depth !== 8) || compression || width <= 0) {
		return null;
	}
	const bottomUp = height > 0;
	height = Math.abs(height);
	const palette = 14 + headerSize;
	const lineWidth = depth === 4 ? (width + 1) >> 1 : width;
	const stride = lineWidth + ((-lineWidth) & 3);
	if (palette + colors * entrySize > bytes.length || bitsOffset + stride * height > bytes.length) {
		return null;
	}

	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++) {
		const row = bitsOffset + (bottomUp ? height - 1 - y : y) * stride;
		for (let x = 0; x < width; x++) {
			const byte = bytes[row + (depth === 4 ? x >> 1 : x)];
			const index = depth === 4 ? (x & 1 ? byte & 15 : byte >> 4) : byte;
			const entry = palette + Math.min(index, colors - 1) * entrySize;
			const out = (y * width + x) * 4;
			data[out] = bytes[entry + 2];
			data[out + 1] = bytes[entry + 1];
			data[out + 2] = bytes[entry];
			data[out + 3] = index === 0 ? 0 : 255;
		}
	}
	return { width, height, data };
}
