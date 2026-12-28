/**
 * What the "?" guides of the sprite window show, one guide per tab.
 *
 * The windows in the guides are drawn (sprite-guide-mocks.js) with the same labels as the
 * real ones, so they are translated and follow the theme. Only the pixels of the sprites
 * are pictures: a few sheets in /sprite-guide/, the same files in every game. Most examples
 * (Madotsuki, Poniko, the TV, the Witch, Oni and Traffic Light) only exist in Yume Nikki,
 * so they are never taken from the sheets of the game being played.
 *
 * Text is looked up with t(). In the texts, **bold** and `code` are shown as such, and
 * {q} is the round "?" button.
 *
 * Blocks:
 *   { mock, marks }                 a drawn window (MOCKS[mock]) with marks 1..marks on it
 *   { steps: [key, ...], plain? }   numbered steps (plain: the "send to chat" icon, no number)
 *   { sub: key }                    small heading
 *   { tip: key, careful? }          tip line
 *   { example, name, text }         animation (GUIDE_ANIMATIONS[example]) next to its description
 *   { beforeAfter: [[image, captionKey], [image, captionKey]] }
 *   { directions: [[animation, labelKey], ...] }
 *   { cardRow: { mock, text?, steps? } }   a small drawing next to a text or steps
 */

export const GUIDE_IMAGE_PATH = "/sprite-guide/";

/** The sheets the drawings take their sprites from: 12 x 8 frames of 24 x 32 (Reimu: 3 x 4). */
export const GUIDE_SHEETS = {
	hero001: { file: "hero-001.webp", width: 288, height: 256 }, // Yume Nikki 主人公_001 (Madotsuki)
	hero005: { file: "hero-005.webp", width: 288, height: 256 }, // Yume Nikki 主人公_005 (Witch, Oni, Traffic Light)
	event023: { file: "event-023.webp", width: 288, height: 256 }, // Yume Nikki イベント_023 (#5: the TV)
	event025: { file: "event-025.webp", width: 288, height: 256 }, // Yume Nikki イベント_025 (#4: Poniko)
	reimu: { file: "reimu-sheet.webp", width: 72, height: 128 }, // this server's Custom4 #2
};

/** Animations played from a sheet: [column, row] of each frame. */
export const GUIDE_ANIMATIONS = {
	// Madotsuki's TV: three color-bar frames, then the red screen
	tv: { sheet: "event023", ms: 200, frames: [[3, 5], [4, 5], [5, 5], [4, 7]] },
	// A different character for each way it faces: Witch up, Oni right, Traffic Light down, Madotsuki left
	identity: { sheet: "hero005", ms: 170, frames: [[0, 0], [3, 1], [9, 2], [6, 3]].flatMap(([col, row]) => walk(col, row, 2)) },
	up: { sheet: "hero005", ms: 170, frames: walk(0, 0) },
	right: { sheet: "hero005", ms: 170, frames: walk(3, 1) },
	down: { sheet: "hero005", ms: 170, frames: walk(9, 2) },
	left: { sheet: "hero005", ms: 170, frames: walk(6, 3) },
};

/** A walk on one row: steps 1, 2, 3, 2 from the frame at `col`. */
function walk(col, row, times = 1) {
	const steps = [[col, row], [col + 1, row], [col + 2, row], [col + 1, row]];
	return Array.from({ length: times }, () => steps).flat();
}

export const SPRITE_GUIDES = {
	all: {
		tab: "sprite.category.all",
		title: "guide.all.title",
		tagline: "guide.all.tagline",
		blocks: [
			{ mock: "all", marks: 5 },
			{ steps: ["guide.all.step1", "guide.all.step2", "guide.all.step3", "guide.all.step4", "guide.all.step5"] },
			{ sub: "guide.all.star.title" },
			{ cardRow: { mock: "starCard", text: "guide.all.star" } },
			{ tip: "guide.all.tip" },
		],
	},
	favorites: {
		tab: "sprite.category.favorites",
		title: "guide.favorites.title",
		tagline: "guide.favorites.tagline",
		blocks: [
			{ mock: "favorites", marks: 2 },
			{ steps: ["guide.favorites.step1", "guide.favorites.step2"] },
			{ steps: ["guide.favorites.share"], plain: true },
			{ tip: "guide.favorites.tip" },
		],
	},
	custom: {
		tab: "sprite.category.custom",
		title: "guide.custom.title",
		tagline: "guide.custom.tagline",
		blocks: [
			{ cardRow: { mock: "reimu", steps: ["guide.custom.step1", "guide.custom.step2", "guide.custom.step3"] } },
			{ tip: "guide.custom.tip" },
		],
	},
	frames: {
		tab: "sprite.category.frames",
		title: "guide.frames.title",
		tagline: "guide.frames.tagline",
		blocks: [
			{ mock: "frames", marks: 2 },
			{ steps: ["guide.frames.step1", "guide.frames.step2"] },
			{ example: "tv", name: "guide.frames.tv.name", text: "guide.frames.tv.text" },
			{ sub: "guide.frames.editor" },
			{ mock: "framesEditor", marks: 7 },
			{ steps: ["guide.frames.editor.step1", "guide.frames.editor.step2", "guide.frames.editor.step3", "guide.frames.editor.step4", "guide.frames.editor.step5", "guide.frames.editor.step6", "guide.frames.editor.step7"] },
			{ sub: "guide.frames.dir" },
			{ directions: [["up", "guide.frames.dir.up"], ["right", "guide.frames.dir.right"], ["down", "guide.frames.dir.down"], ["left", "guide.frames.dir.left"]] },
			{ example: "identity", name: "guide.frames.dir.name", text: "guide.frames.dir.text" },
			{ mock: "dirEditor", marks: 5 },
			{ steps: ["guide.frames.dir.step1", "guide.frames.dir.step2", "guide.frames.dir.step3", "guide.frames.dir.step4", "guide.frames.dir.step5"] },
			{ tip: "guide.frames.dir.tip" },
			{ tip: "guide.frames.careful", careful: true },
		],
	},
	overrides: {
		tab: "sprite.category.overrides",
		title: "guide.overrides.title",
		tagline: "guide.overrides.tagline",
		blocks: [
			{ beforeAfter: [["game-before.webp", "guide.overrides.before"], ["game-after.webp", "guide.overrides.after"]] },
			{ sub: "guide.overrides.making" },
			{ mock: "overridesEditor", marks: 7 },
			{ steps: ["guide.overrides.step1", "guide.overrides.step2", "guide.overrides.step3", "guide.overrides.step4", "guide.overrides.step5", "guide.overrides.step6", "guide.overrides.step7"] },
			{ sub: "guide.overrides.list" },
			{ mock: "overrides", marks: 6 },
			{ steps: ["guide.overrides.list.step1", "guide.overrides.list.step2", "guide.overrides.list.step3", "guide.overrides.list.step4", "guide.overrides.list.step5", "guide.overrides.list.step6"] },
			{ tip: "guide.overrides.tip" },
		],
	},
};

/** The text keys of the guides (also the shared ones), for checks. */
export function guideTextKeys() {
	// guide.custom.sheet: the caption under Reimu's sheet, in the "reimu" drawing
	const keys = new Set(["guide.button", "guide.close", "guide.tipLabel", "guide.carefulLabel", "guide.custom.sheet"]);
	for (const guide of Object.values(SPRITE_GUIDES)) {
		keys.add(guide.tab);
		keys.add(guide.title);
		keys.add(guide.tagline);
		for (const block of guide.blocks) {
			for (const key of block.steps ?? []) keys.add(key);
			if (block.sub) keys.add(block.sub);
			if (block.tip) keys.add(block.tip);
			if (block.example) { keys.add(block.name); keys.add(block.text); }
			for (const [, key] of block.beforeAfter ?? []) keys.add(key);
			for (const [, key] of block.directions ?? []) keys.add(key);
			if (block.cardRow?.text) keys.add(block.cardRow.text);
			for (const key of block.cardRow?.steps ?? []) keys.add(key);
		}
	}
	return [...keys];
}

/** The picture files of the guides, for checks. */
export function guideImages() {
	const images = new Set(Object.values(GUIDE_SHEETS).map(sheet => sheet.file));
	for (const guide of Object.values(SPRITE_GUIDES)) {
		for (const block of guide.blocks) {
			for (const [image] of block.beforeAfter ?? []) images.add(image);
		}
	}
	return [...images];
}
