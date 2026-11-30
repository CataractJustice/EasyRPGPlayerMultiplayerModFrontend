// Helpers for the system border tests (Node only).
import fs from "node:fs";
import zlib from "node:zlib";

export const SYSTEM_DIR = new URL("../games/yumenikki/System/", import.meta.url);

/** Decode an RPG Maker XYZ image: palette index 0 is transparent. */
export function decodeXYZ(file) {
	const bytes = fs.readFileSync(file);
	const width = bytes[4] | (bytes[5] << 8);
	const height = bytes[6] | (bytes[7] << 8);
	const raw = zlib.inflateSync(bytes.subarray(8));
	const palette = raw.subarray(0, 768);
	const indices = raw.subarray(768, 768 + width * height);
	const data = new Uint8ClampedArray(width * height * 4);
	for (let i = 0; i < width * height; i++) {
		const k = indices[i];
		data.set([palette[k * 3], palette[k * 3 + 1], palette[k * 3 + 2], k === 0 ? 0 : 255], i * 4);
	}
	return { width, height, data, indices, palette };
}

export function systemFile(name) {
	return new URL(name, SYSTEM_DIR);
}

function crc32(buffer) {
	let crc = ~0;
	for (const byte of buffer) {
		crc ^= byte;
		for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
	}
	return ~crc >>> 0;
}

function chunk(type, body) {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(body.length);
	const typed = Buffer.concat([Buffer.from(type), body]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(typed));
	return Buffer.concat([length, typed, crc]);
}

/**
 * Encode a paletted PNG. `filter` (0-4) is applied to every scanline so the
 * decoder's unfiltering can be tested; `interlace` only sets the header flag.
 */
export function encodePalettedPNG({ width, height, indices, palette, bitDepth = 8, filter = 0, interlace = 0, colorType = 3 }) {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = bitDepth;
	header[9] = colorType;
	header[12] = interlace;

	const rowBytes = Math.ceil((width * bitDepth) / 8);
	const rows = Buffer.alloc(rowBytes * height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const bit = x * bitDepth;
			rows[y * rowBytes + (bit >> 3)] |= indices[y * width + x] << (8 - bitDepth - (bit & 7));
		}
	}
	const paeth = (a, b, c) => {
		const p = a + b - c;
		const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
		return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
	};
	const filtered = Buffer.alloc((rowBytes + 1) * height);
	for (let y = 0; y < height; y++) {
		filtered[y * (rowBytes + 1)] = filter;
		for (let i = 0; i < rowBytes; i++) {
			const value = rows[y * rowBytes + i];
			const left = i ? rows[y * rowBytes + i - 1] : 0;
			const up = y ? rows[(y - 1) * rowBytes + i] : 0;
			const upLeft = i && y ? rows[(y - 1) * rowBytes + i - 1] : 0;
			const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
			filtered[y * (rowBytes + 1) + 1 + i] = (value - predictor) & 255;
		}
	}
	return new Uint8Array(Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("PLTE", Buffer.from(palette)),
		chunk("IDAT", zlib.deflateSync(filtered)),
		chunk("IEND", Buffer.alloc(0)),
	]));
}

/**
 * Build a 32x32 tile from ASCII art. `legend` maps a character to [r, g, b] or
 * [r, g, b, a]; "." is transparent unless the legend says otherwise.
 */
export function tileFromArt(art, legend) {
	const size = 32;
	const data = new Uint8ClampedArray(size * size * 4);
	art.forEach((line, y) => {
		for (let x = 0; x < size; x++) {
			const color = legend[line[x]] ?? [0, 0, 0, 0];
			data.set([color[0], color[1], color[2], color[3] ?? 255], (y * size + x) * 4);
		}
	});
	return { width: size, height: size, data };
}

export function cloneTile(tile) {
	return { width: tile.width, height: tile.height, data: new Uint8ClampedArray(tile.data) };
}

/** Replace every transparent pixel with a solid colour (what "fake transparency" is). */
export function makeFake(tile, [r, g, b]) {
	const copy = cloneTile(tile);
	for (let i = 0; i < copy.data.length; i += 4) {
		if (copy.data[i + 3] === 0) copy.data.set([r, g, b, 255], i);
	}
	return copy;
}

export function alphaMask(tile) {
	return Array.from({ length: tile.width * tile.height }, (_, i) => tile.data[i * 4 + 3]);
}
