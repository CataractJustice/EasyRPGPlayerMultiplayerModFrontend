import { SPRITES_PER_PAGE } from "./config.js";
import { t } from "./i18n.js";
import { loadItem, saveItem, removeItem } from "./storage.js";
import {
	getSpriteFavorites,
	saveSpriteFavorite,
	removeSpriteFavorite
} from "./api-sprite-favorites.js";
import { fetchCustomCharsets } from "./api-customcharsets.js";
import { fetchGameList } from "./api-games.js";
import {
	loadCharsetCatalog,
	loadCharsetImage,
	loadCharsetImageUrl,
	findSheet,
	foldSheetName
} from "./charset-catalog.js";
import { createShareButton } from "./sprite-share.js";

const SPRITE_CATEGORY_KEY = "sprite-picker-category";

// Which of the 8 sprites of a sheet are empty, by sheet URL (each sheet is checked once)
const emptySlotCache = new Map();

/**
 * Finds the empty sprites of a charset sheet. A sprite is empty when every pixel of
 * its block is the same colour: fully transparent, or only the transparent key colour
 * (like a magenta background). One different pixel is enough to keep it, so sheets
 * that only use a few of their 8 spaces keep every sprite that has anything in it.
 * @param {string} url
 * @returns {Promise<Set<number>>} indexes (0-7) of the empty sprites
 */
function findEmptySlots(url) {
    let promise = emptySlotCache.get(url);
    if (!promise) {
        promise = (async () => {
            const source = await loadCharsetImageUrl(url);
            const width = source.width;
            const height = source.height;
            const blockWidth = width / 4;
            const blockHeight = height / 2;
            if (!Number.isInteger(blockWidth) || !Number.isInteger(blockHeight) || !width || !height) {
                return new Set();
            }
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(source, 0, 0);
            const pixels = new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer);
            const empty = new Set();
            for (let index = 0; index < 8; index++) {
                const x0 = (index % 4) * blockWidth;
                const y0 = Math.floor(index / 4) * blockHeight;
                const first = pixels[y0 * width + x0];
                let uniform = true;
                for (let y = y0; y < y0 + blockHeight && uniform; y++) {
                    const row = y * width;
                    for (let x = x0; x < x0 + blockWidth; x++) {
                        if (pixels[row + x] !== first) {
                            uniform = false;
                            break;
                        }
                    }
                }
                if (uniform) {
                    empty.add(index);
                }
            }
            return empty;
        })().catch(() => new Set()); // Can't check it: keep all 8
        emptySlotCache.set(url, promise);
    }
    return promise;
}

/**
 * Splits the key a favorite is kept under ("sheet:index") into its parts,
 * or returns null when it is not a sprite the server would take.
 */
function parseFavoriteKey(key) {
    const separator = key.lastIndexOf(":");
    const sheet = key.substring(0, separator);
    const index = Number(key.substring(separator + 1));
    if (separator <= 0 || !Number.isInteger(index) || index < 0 || index > 7) {
        return null;
    }
    return { sheet, index };
}

/**
 * Loads a character sprite and creates an animated canvas.
 *
 * @param {string} spriteFile - Sprite sheet filename or URL.
 * @param {number} spriteIndex - Character index (0-7).
 * @param {HTMLElement} container - Canvas parent element.
 * @param {object} options - Animation options.
 * @returns {Promise<{ canvas: HTMLCanvasElement, stop: Function, setDirection: Function, setFrame: Function }>}
 */
export async function createAnimatedSprite(
    spriteFile,
    spriteIndex = 0,
    container = document.body,
    options = {}
) {
    const {
        scale = 1,
        frameDuration = 150,
        directionDuration = 1500,
        background = "transparent",
        autoSpin = true
    } = options;

    const sheet = await loadCharsetImageUrl(spriteFile);

    const sheetWidth = sheet.width;
    const sheetHeight = sheet.height;

    const spriteWidth = sheetWidth / 4;
    const spriteHeight = sheetHeight / 2;

    const frameWidth = spriteWidth / 3;
    const frameHeight = spriteHeight / 4;

    if (
        !Number.isInteger(frameWidth) ||
        !Number.isInteger(frameHeight) ||
        spriteIndex < 0 ||
        spriteIndex > 7
    ) {
        throw new Error("Invalid sprite sheet dimensions or sprite index.");
    }

    const spriteX = (spriteIndex % 4) * spriteWidth;
    const spriteY = Math.floor(spriteIndex / 4) * spriteHeight;

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    canvas.width = frameWidth * scale;
    canvas.height = frameHeight * scale;

    canvas.style.imageRendering = "pixelated";
    canvas.style.background = background;

    container.appendChild(canvas);

    const WALK_FRAMES = [1, 0, 1, 2];
    let direction = 2;
    let walkStep = 0;
    let frame = WALK_FRAMES[walkStep];

let lastFrameTime = 0;
let lastDirectionTime = 0;
let animationId;

let animationEnabled = options.animate !== false;
let stopped = false;

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const sx = spriteX + frame * frameWidth;
    const sy = spriteY + direction * frameHeight;

    ctx.drawImage(
        sheet,
        sx,
        sy,
        frameWidth,
        frameHeight,
        0,
        0,
        canvas.width,
        canvas.height
    );
}

function animate(timestamp) {
    if (stopped || !animationEnabled) return;

    if (!lastFrameTime) {
        lastFrameTime = timestamp;
        lastDirectionTime = timestamp;
    }

    if (timestamp - lastFrameTime >= frameDuration) {
        walkStep = (walkStep + 1) % WALK_FRAMES.length;
        frame = WALK_FRAMES[walkStep];
        lastFrameTime = timestamp;
    }

    if (
        autoSpin &&
        timestamp - lastDirectionTime >= directionDuration
    ) {
        direction = (direction + 1) % 4;
        lastDirectionTime = timestamp;
    }

    draw();

    animationId = requestAnimationFrame(animate);
}

function startAnimation() {
    if (stopped || animationEnabled === false) return;

    if (animationId !== undefined) return;

    lastFrameTime = 0;
    lastDirectionTime = 0;

    animationId = requestAnimationFrame(timestamp => {
        animationId = undefined;
        animate(timestamp);
    });
}

function stopAnimation() {
    if (animationId !== undefined) {
        cancelAnimationFrame(animationId);
        animationId = undefined;
    }
}

draw();

if (animationEnabled) {
    startAnimation();
}

return {
    canvas,

    stop() {
        stopped = true;
        stopAnimation();
    },

    setAnimationEnabled(enabled) {
        animationEnabled = enabled;

        if (enabled) {
            startAnimation();
        } else {
            stopAnimation();
        }
    },

    setDirection(newDirection) {
        direction = ((newDirection % 4) + 4) % 4;
        draw();
    },

    setFrame(newFrame) {
        frame = ((newFrame % 3) + 3) % 3;
        draw();
    }
};
}

/**
 * Controller for the character sprite picker modal.
 */
export class SpritePickerController {
    #gameId = null;
    #gameIndex = null;
    #pageIndex = 0;
    #selected = null;
    #items = [];
    #animations = [];
    #renderId = 0;
    #elements = {};
    #getPlayerFrame = null;
    #animationEnabled = true;
    #animationToggle = null;
    #category = "all";
    // The tab picked last time is opened again, also after a page refresh
    #categoryRestored = false;
    #favorites = new Set();
    #favoriteAdds = Promise.resolve();
    // The game the favorites in #favorites were loaded for
    #favoritesGameId = null;
    #getAccountId = null;
    #openFrameEditor = null;
    #frameSets = null;
    #indexPromise = null;
    #catalogPromise = null;
    #searchQuery = "";
    #selectedGame = "current";
    #games = [];
    // Cards of the "Frame sets" tab: {set, button, canvas, image, cell}
    #frameSetCards = [];
    #frameSetTimer = null;
    // Sheet URL -> indexes of its empty sprites, once checked (see findEmptySlots)
    #emptySlots = new Map();
    #emptyScanStarted = false;
    #frameSetTick = 0;
    // The Sprite Overrides tab: {open(), close(), panel} (see setOverridesTab)
    #overridesTab = null;
    // The "?" guide of the open tab: {close()} (see setGuide)
    #guide = null;

    /**
     * @param {Object} elements - DOM element references.
     * @param {HTMLElement} elements.modal
     * @param {HTMLElement} elements.grid
     * @param {HTMLElement} elements.page
     * @param {HTMLButtonElement} elements.prev
     * @param {HTMLButtonElement} elements.next
     * @param {HTMLButtonElement} elements.close
     * @param {HTMLButtonElement} elements.remove
     * @param {Function} getPlayerFrame - Returns the player iframe element.
     * @param {Function} [getAccountId] - Returns the current account id string,
     *   or null when there is no persistent account.
     * @param {Function} [openFrameEditor] - Called with (sheet, index) to open the
     *   custom frames editor on a sheet. sheet is null for "wherever you were".
     * @param {Object} [frameSets] - The saved custom frame sets, shown in their own tab:
     *   {store, apply(set), edit(set), disable(), isActive(set)}.
     */
    constructor(elements, getPlayerFrame, getAccountId = null, openFrameEditor = null, frameSets = null) {
        this.#elements = elements;
        this.#getPlayerFrame = getPlayerFrame;
        this.#getAccountId = getAccountId;
        this.#openFrameEditor = openFrameEditor;
        this.#frameSets = frameSets;
        this.#frameSets?.store.onChange(() => {
            if (!this.#elements.modal.hidden && this.#category === "frames") {
                this.#renderPage();
            }
        });

        this.#elements.prev.addEventListener("click", () => this.#prevPage());
        this.#elements.next.addEventListener("click", () => this.#nextPage());
        this.#elements.close.addEventListener("click", () => this.close());
        this.#elements.remove.addEventListener("click", () => this.#removeSelection());

        const pageInput = this.#elements.page?.querySelector("#sprite-page-input");
        if (pageInput) {
            const navigateFromInput = () => {
                const value = parseInt(pageInput.value, 10) || 1;
                const max = parseInt(pageInput.getAttribute("max"), 10) || 1;
                const page = Math.min(Math.max(value, 1), max) - 1;
                if (page !== this.#pageIndex) {
                    this.#pageIndex = page;
                    this.#renderPage();
                }
            };
            pageInput.addEventListener("keydown", (event) => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    navigateFromInput();
                }
            });
            pageInput.addEventListener("blur", navigateFromInput);
        }

        this.#elements.categoryAll = document.getElementById("sprite-category-all");

        this.#elements.categoryFavorites =
            document.getElementById("sprite-category-favorites");

        this.#elements.categoryCustom =
            document.getElementById("sprite-category-custom");

        this.#elements.categoryFrames =
            document.getElementById("sprite-category-frames");

        this.#elements.categoryOverrides =
            document.getElementById("sprite-category-overrides");

        this.#elements.categoryFrames?.addEventListener("click", () => {
            this.#setCategory("frames");
        });

        this.#elements.categoryOverrides?.addEventListener("click", () => {
            this.#setCategory("overrides");
        });

        this.#elements.categoryAll.addEventListener("click", () => {
            this.#setCategory("all");
        });

        this.#elements.categoryFavorites.addEventListener("click", () => {
            this.#setCategory("favorites");
        });

        this.#elements.categoryCustom.addEventListener("click", () => {
            this.#setCategory("custom");
        });

        const sheetSearch = this.#elements.sheetSearch ?? document.getElementById("sprite-sheet-search");
        const sheetSearchClear = this.#elements.sheetSearchClear ?? document.getElementById("sprite-sheet-search-clear");
        const gameSelect = this.#elements.gameSelect ?? document.getElementById("sprite-game-select");
        const filterBar = this.#elements.filterBar ?? document.getElementById("sprite-filter-bar");
        this.#elements.sheetSearch = sheetSearch;
        this.#elements.sheetSearchClear = sheetSearchClear;
        this.#elements.searchWrap = sheetSearch?.closest(".sprite-search") ?? null;
        this.#elements.gameSelect = gameSelect;
        this.#elements.filterBar = filterBar;

        gameSelect?.addEventListener("change", () => {
            this.#selectedGame = gameSelect.value || "current";
            this.#pageIndex = 0;
            this.#renderPage();
        });

        if (sheetSearch) {
            sheetSearch.addEventListener("input", () => {
                this.#searchQuery = sheetSearch.value;
                this.#pageIndex = 0;
                this.#updateSearchClear();
                this.#renderPage();
            });
        }

        sheetSearchClear?.addEventListener("click", () => {
            this.#clearSearch();
            sheetSearch?.focus();
        });

        this.#elements.modal.addEventListener("click", (event) => {
            if (event.target === this.#elements.modal) {
                this.close();
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !this.#elements.modal.hidden) {
                this.close();
            }
        });
        this.#animationToggle = document.getElementById("sprite-animation-toggle");

        if (this.#animationToggle) {
            const savedPreference = localStorage.getItem("sprite-animation-enabled");
        
            this.#animationEnabled = savedPreference === null
                ? true
                : savedPreference === "true";
        
            this.#animationToggle.checked = this.#animationEnabled;
        
            this.#animationToggle.addEventListener("change", () => {
    this.#animationEnabled = this.#animationToggle.checked;

    localStorage.setItem(
        "sprite-animation-enabled",
        String(this.#animationEnabled)
    );

    // Update existing animations instead of re-rendering sprites.
    for (const animation of this.#animations) {
        animation.setAnimationEnabled(this.#animationEnabled);
    }
    this.#restartFrameSetAnimation();
});
        }
    }

    /**
     * `search`: a sheet name to look for (a sprite clicked in the chat), shown in the All tab.
     */
    async open(gameId, gameIndexPromise, { search = null } = {}) {
        const gameChanged = this.#gameId !== gameId;
        this.#gameId = gameId;
        if (typeof search === "string") {
            this.#categoryRestored = true;
            if (this.#category !== "all") this.#setCategory("all");
            this.#searchQuery = search;
            this.#pageIndex = 0;
            if (this.#elements.sheetSearch) {
                this.#elements.sheetSearch.value = search;
            }
            this.#updateSearchClear();
        } else if (gameChanged) {
            this.#searchQuery = "";
            this.#selectedGame = "current";
            if (this.#elements.sheetSearch) {
                this.#elements.sheetSearch.value = "";
            }
            this.#updateSearchClear();
        }
        if (gameIndexPromise !== this.#indexPromise) {
            this.#catalogPromise = null;
        }
        this.#indexPromise = gameIndexPromise;

        if (!this.#categoryRestored) {
            this.#categoryRestored = true;
            const saved = loadItem(SPRITE_CATEGORY_KEY);
            if (["all", "favorites", "custom", "frames", "overrides"].includes(saved) && saved !== this.#category) {
                this.#setCategory(saved);
            }
        }

        await this.#loadFavoritesFromServer();

        this.#elements.modal.hidden = false;
        if (this.#category === "overrides") {
            this.#overridesTab?.open();
        }

        try {
            if (!this.#games.length) {
                this.#games = await fetchGameList();
            }
            this.#populateGameSelect();

            this.#gameIndex = await gameIndexPromise;
            const charset = this.#gameIndex?.cache?.charset || {};
            const otherGameIds = this.#games
                .map((game) => game.id)
                .filter((id) => id && id !== this.#gameId)
                .sort((a, b) => b.length - a.length);

            const detectGame = (filename) => {
                for (const otherId of otherGameIds) {
                    if (filename.startsWith(`${otherId}_`) || filename.startsWith(`$${otherId}_`)) {
                        return otherId;
                    }
                }
                return this.#gameId;
            };

            // The index lists every file twice (with and without its extension) and also
            // holds entries that are not sprite sheets (_dirname, Thumbs.db). Only the key
            // without extension is a sheet name the game can load, so keep just those.
            const IMAGE_FILE = /\.(png|bmp|xyz)$/i;
            this.#items = Object.entries(charset)
                .filter(([sheet, filename]) =>
                    typeof filename === "string" &&
                    IMAGE_FILE.test(filename) &&
                    !IMAGE_FILE.test(sheet)
                )
                .flatMap(
                ([sheet, filename]) => {
                    const game = detectGame(filename);
                    return Array.from({ length: 8 }, (_, index) => ({
                        sheet,
                        filename,
                        index,
                        source: "game",
                        game
                    }));
                }
            );

            if (typeof search === "string" && this.#selectedGame === "current") {
                const foldedSearch = foldSheetName(search.trim());
                if (foldedSearch) {
                    const hasInCurrent = this.#items.some(
                        (item) => item.game === this.#gameId && foldSheetName(item.sheet).includes(foldedSearch)
                    );
                    if (!hasInCurrent) {
                        const matchOther = this.#items.find(
                            (item) => item.game !== this.#gameId && foldSheetName(item.sheet).includes(foldedSearch)
                        );
                        if (matchOther) {
                            this.#selectedGame = matchOther.game;
                            if (this.#elements.gameSelect) {
                                this.#elements.gameSelect.value = this.#selectedGame;
                            }
                        }
                    }
                }
            }

            const totalPages = Math.max(1, Math.ceil(this.#items.length / SPRITES_PER_PAGE));
            this.#pageIndex = Math.min(this.#pageIndex, totalPages - 1);

            try {
                const customCharsets = await fetchCustomCharsets();
                const customItems = Object.entries(customCharsets)
                    .filter(([sheet, filename]) => typeof filename === "string")
                    .flatMap(
                        ([sheet, filename]) =>
                            Array.from({ length: 8 }, (_, index) => ({
                                sheet,
                                filename,
                                index,
                                source: "custom"
                            }))
                    );
                this.#items = [...this.#items, ...customItems];
            } catch (error) {
                console.warn("Could not load custom charsets", error);
            }

            await this.#renderPage();
        } catch (error) {
            this.#cleanup();

            const message = document.createElement("p");
            message.textContent = t("sprite.error.load");
            this.#elements.grid.appendChild(message);

            console.error(error);
        }
    }

    close() {
        this.#elements.modal.hidden = true;
        this.#guide?.close();
        this.#cleanup();
        if (this.#category === "overrides") {
            this.#overridesTab?.close();
        }
    }

    /**
     * The Sprite Overrides tab. Its panel takes the place of the grid while the tab is open.
     * @param {{open: Function, close: Function, panel: HTMLElement}} tab
     */
    /** The tab that is open: "all", "favorites", "custom", "frames" or "overrides". */
    get category() {
        return this.#category;
    }

    /**
     * The "?" guide: it explains one tab, so it closes when another tab is picked
     * or the window closes.
     * @param {{close: Function}} guide
     */
    setGuide(guide) {
        this.#guide = guide;
    }

    setOverridesTab(tab) {
        this.#overridesTab = tab;
    }

    #cleanup() {
        this.#renderId++;
        this.#stopFrameSetAnimation();
        this.#frameSetCards = [];

        for (const animation of this.#animations) {
            try {
                animation.stop();
                animation.canvas.remove();
            } catch (e) {
                console.warn("Sprite cleanup failed:", e);
            }
        }

        this.#animations = [];
        this.#elements.grid.replaceChildren();
    }

    #updateSelection() {
        this.#elements.grid.querySelectorAll(".sprite-item").forEach(item => {
            const selected =
                this.#selected &&
                item.dataset.sheet === this.#selected.sheet &&
                Number(item.dataset.index) === this.#selected.index;

            const button = item.querySelector(".sprite-select");

            button?.classList.toggle("selected", !!selected);

            button?.setAttribute(
                "aria-pressed",
                String(!!selected)
            );
        });
    }

    #updatePagination() 
    {
        const items = this.#getVisibleItems();

        const totalPages = Math.max(
            1,
            Math.ceil(items.length / SPRITES_PER_PAGE)
        );

        this.#pageIndex = Math.min(
            this.#pageIndex,
            totalPages - 1
        );

        this.#elements.prev.disabled = this.#pageIndex === 0;

        this.#elements.next.disabled =
            this.#pageIndex >= totalPages - 1;

        const pageInput = this.#elements.page?.querySelector("#sprite-page-input");
        const pageTotal = this.#elements.page?.querySelector("#sprite-page-total");
        if (pageInput) {
            pageInput.setAttribute("max", String(totalPages));
            pageInput.value = String(this.#pageIndex + 1);
        }
        if (pageTotal) {
            pageTotal.textContent = ` / ${totalPages}`;
        }
    }
    async #renderPage() {
    this.#cleanup();

    const renderId = this.#renderId;

    // Skip empty sprite spaces: check the sheets on this page first; whatever turns out
    // empty is dropped and the next sprites move up to fill the page.
    if (this.#category !== "frames") {
        for (let pass = 0; pass < 10; pass++) {
            const visible = this.#getVisibleItems();
            const pageStart = Math.min(this.#pageIndex, Math.max(0, Math.ceil(visible.length / SPRITES_PER_PAGE) - 1)) * SPRITES_PER_PAGE;
            if (!await this.#checkEmptySlots(visible.slice(pageStart, pageStart + SPRITES_PER_PAGE))) {
                break;
            }
            if (renderId !== this.#renderId) return;
        }
        if (renderId !== this.#renderId) return;
        this.#scanAllEmptySlots();
    }

    const visibleItems = this.#getVisibleItems();

    const totalPages = Math.max(
        1,
        Math.ceil(visibleItems.length / SPRITES_PER_PAGE)
    );

    this.#pageIndex = Math.min(
        this.#pageIndex,
        totalPages - 1
    );

    const start = this.#pageIndex * SPRITES_PER_PAGE;

    const items = visibleItems.slice(
        start,
        start + SPRITES_PER_PAGE
    );

    if (this.#category === "frames") {
        await this.#renderFrameSets(renderId);
        return;
    }

    if (this.#category === "overrides") {
        return;
    }

    this.#updatePagination();

    if (!items.length) {
        const empty = document.createElement("p");

        empty.textContent =
            this.#searchQuery.trim()
                ? t("sheets.none")
                : this.#category === "favorites"
                    ? t("sprite.empty.favorites")
                    : this.#category === "custom"
                        ? t("sprite.empty.custom")
                        : t("sprite.empty.all");

        this.#elements.grid.appendChild(empty);
        return;
    }

    // Store references to boxes and their sprite information.
    const spriteElements = [];

    // =====================================
    // PHASE 1: CREATE ALL SPRITE BOXES
    // =====================================

    for (const sprite of items) {
        const { sheet, filename, index } = sprite;

        const item = document.createElement("div");

        item.className = "sprite-item";
        item.dataset.sheet = sheet;
        item.dataset.index = String(index);

        const selectButton = document.createElement("button");

        selectButton.type = "button";
        selectButton.className = "sprite-select";
        selectButton.setAttribute("aria-pressed", "false");

        const label = document.createElement("span");

		label.className = "sprite-label";
		label.textContent = t("sprite.label", { sheet, index });

        const star = document.createElement("button");

        const favorite = this.#isFavorite(sheet, index);

        star.type = "button";
        star.className = "sprite-favorite";
        star.textContent = favorite ? "★" : "☆";

        star.classList.toggle("favorited", favorite);

		star.setAttribute(
			"aria-label",
			favorite ? t("sprite.favorite.remove") : t("sprite.favorite.add")
		);

        star.setAttribute("aria-pressed", String(favorite));

        star.addEventListener("click", event => {
            event.stopPropagation();

            this.#toggleFavorite(sheet, index, star);
        });

        selectButton.addEventListener("click", () => {
            if (
                this.#selected &&
                this.#selected.sheet === sheet &&
                this.#selected.index === index
            ) {
                return;
            }

            this.#selected = { sheet, index };

            this.#updateSelection();

            // Custom frames would hide the sprite that was just chosen
            this.#frameSets?.disable();
            this.#markFrameSets();

            const player = this.#getPlayerFrame();

            player?.contentWindow?.easyrpgPlayer
                ?.setOwnSprite?.(sheet, index);
            saveItem(this.#getChosenKey(), JSON.stringify({ sheet, index }));
        });

        // Double click: the whole sheet of this sprite, to make a custom one from it
        selectButton.addEventListener("dblclick", () => {
            this.#openFrameEditor?.(sheet, index);
        });

        selectButton.appendChild(label);

        item.appendChild(selectButton);
        item.appendChild(star);
        // Favorites can be sent to the chat, for the others to add to theirs
        if (this.#category === "favorites") {
            item.appendChild(createShareButton("sprite", () => ({ sheet, index }), "sprite-share"));
        }

        // Append every box immediately.
        this.#elements.grid.appendChild(item);

        spriteElements.push({
            item,
            selectButton,
            sprite
        });
    }

    // =====================================
    // PHASE 2: LOAD SPRITES
    // =====================================

    const loadSprite = async ({ item, selectButton, sprite }) => {
        if (renderId !== this.#renderId) return;

        const { sheet, filename, index } = sprite;

        try {
            const spriteFile =
                `/games/${encodeURIComponent(this.#gameId)}/CharSet/${filename}`;

            const result = await createAnimatedSprite(
                spriteFile,
                index,
                selectButton,
                {
                    animate: this.#animationEnabled
                }
            );

            // Prevent stale asynchronous results.
            if (renderId !== this.#renderId || !item.isConnected) {
                result.stop();
                result.canvas.remove();
                return;
            }

            this.#animations.push(result);

            result.canvas.classList.add("sprite-preview");
            result.canvas.setAttribute("aria-hidden", "true");

            selectButton.insertBefore(
                result.canvas,
                selectButton.firstChild
            );

        } catch (error) {
            console.warn(
                `Could not load sprite ${sheet} #${index}:`,
                error
            );

            if (renderId === this.#renderId && item.isConnected) {
                const errorLabel = document.createElement("small");

                errorLabel.textContent = t("sprite.previewUnavailable");

                selectButton.appendChild(errorLabel);
            }
        }
    };

    // Load all sprites concurrently, after all boxes exist.
    await Promise.all(spriteElements.map(loadSprite));

    if (renderId !== this.#renderId) return;

    this.#updateSelection();
}

    #prevPage() {
        if (this.#pageIndex > 0) {
            this.#pageIndex--;
            this.#renderPage();
        }
    }

    #nextPage() {
        const totalPages = Math.ceil(
            this.#getVisibleItems().length / SPRITES_PER_PAGE
        );

        if (this.#pageIndex < totalPages - 1) {
            this.#pageIndex++;
            this.#renderPage();
        }
    }

    #removeSelection() {
        // Back to the real sprite also means no custom frames
        this.#frameSets?.disable();
        this.#markFrameSets();

        if (!this.#selected) return;

        this.#selected = null;
        this.#updateSelection();
        removeItem(this.#getChosenKey());

        const player = this.#getPlayerFrame();
        player?.contentWindow?.easyrpgPlayer?.unsetOwnSprite?.();
    }

    // ---------- the chosen sprite, kept after a page refresh ----------

    #getChosenKey(gameId = this.#gameId) {
        return `sprite-chosen:${gameId}`;
    }

    /**
     * Puts the sprite chosen last time back on once the game has started (after a page refresh).
     * @param {string} gameId
     */
    restoreChosenSprite(gameId) {
        let chosen = null;
        try {
            chosen = JSON.parse(loadItem(this.#getChosenKey(gameId)) || "null");
        } catch (_) {
            chosen = null;
        }
        if (!chosen || typeof chosen.sheet !== "string" || !Number.isInteger(chosen.index)) return;
        // The game sets its own sprite when a game is started or loaded; wait for that first
        const started = Date.now();
        const timer = window.setInterval(() => {
            const player = this.#getPlayerFrame()?.contentWindow?.easyrpgPlayer;
            if (Date.now() - started > 10 * 60 * 1000) {
                window.clearInterval(timer);
                return;
            }
            // Only a sheet name means a game is running (on the title screen it is still empty)
            if (!player?.getOwnGameSprite?.()?.split("\t")[0] || !player.setOwnSprite) return;
            window.clearInterval(timer);
            player.setOwnSprite(chosen.sheet, chosen.index);
            this.#selected = { sheet: chosen.sheet, index: chosen.index };
            this.#updateSelection();
        }, 1000);
    }

    // ---------- frame sets (the "Frame sets" tab) ----------

    #ensureCatalog() {
        if (!this.#catalogPromise) {
            this.#catalogPromise = loadCharsetCatalog(this.#indexPromise);
        }
        return this.#catalogPromise;
    }

    #setPaginationVisible(visible) {
        this.#elements.page?.closest(".sprite-pagination")?.classList.toggle("is-hidden", !visible);
    }

    async #renderFrameSets(renderId) {
        const grid = this.#elements.grid;
        const sets = this.#frameSets ? this.#frameSets.store.list() : [];
        this.#setPaginationVisible(false);

        if (sets.length === 0) {
            const empty = document.createElement("p");
            empty.className = "frameset-empty";
            empty.textContent = t("frames.sets.empty");
            grid.appendChild(empty);
            grid.appendChild(this.#createFrameSetAddCard());
            return;
        }

        const cards = sets.map(set => this.#createFrameSetCard(set));
        for (const card of cards) {
            grid.appendChild(card.item);
        }
        // Always last, however many sets there are
        grid.appendChild(this.#createFrameSetAddCard());
        this.#frameSetCards = cards;
        this.#markFrameSets();

        const catalog = await this.#ensureCatalog();
        await Promise.all(cards.map(async card => {
            const entry = findSheet(catalog, card.set.sheet);
            if (!entry) {
                card.button.classList.add("unavailable");
                return;
            }
            try {
                const image = await loadCharsetImage(this.#gameId, entry.filename);
                if (renderId !== this.#renderId) return;
                const width = image.width / 12;
                const height = image.height / 8;
                if (!Number.isInteger(width) || !Number.isInteger(height)) return;
                const scale = Math.max(1, Math.floor(Math.min(48 / width, 64 / height)));
                card.canvas.width = width * scale;
                card.canvas.height = height * scale;
                // Fits the card whatever the size of a frame is
                const fit = Math.min(48 / card.canvas.width, 64 / card.canvas.height, 2);
                card.canvas.style.width = `${Math.round(card.canvas.width * fit)}px`;
                card.canvas.style.height = `${Math.round(card.canvas.height * fit)}px`;
                card.image = image;
                card.cell = { width, height };
                this.#drawFrameSetCard(card, 0);
            } catch (error) {
                console.warn(`Could not load sheet ${card.set.sheet}:`, error);
                card.button.classList.add("unavailable");
            }
        }));

        if (renderId !== this.#renderId) return;
        this.#restartFrameSetAnimation();
    }

    // The "+" square at the end of the Frame Sets tab: opens the custom frames editor
    #createFrameSetAddCard() {
        const item = document.createElement("div");
        item.className = "sprite-item frameset-add";

        const button = document.createElement("button");
        button.type = "button";
        button.className = "sprite-select";
        button.title = t("frames.open.title");

        const plus = document.createElement("span");
        plus.className = "frameset-add-plus";
        plus.setAttribute("aria-hidden", "true");
        plus.textContent = "+";

        const label = document.createElement("span");
        label.className = "sprite-label";
        label.textContent = t("frames.sets.new");

        button.append(plus, label);
        button.addEventListener("click", () => {
            this.#openFrameEditor?.(this.#selected?.sheet ?? null, this.#selected?.index);
        });
        item.appendChild(button);
        return item;
    }

    #createFrameSetCard(set) {
        const item = document.createElement("div");
        item.className = "sprite-item frameset-item";
        item.dataset.setId = set.id;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "sprite-select";
        button.title = t("frames.sets.use.title");
        button.setAttribute("aria-pressed", "false");

        const canvas = document.createElement("canvas");
        canvas.className = "sprite-preview";
        canvas.setAttribute("aria-hidden", "true");

        const label = document.createElement("span");
        label.className = "sprite-label";
        label.textContent = set.name || t("frames.sets.defaultName", { sheet: set.sheet, count: set.frames.length });

        const count = document.createElement("small");
        count.className = "frameset-count";
        count.textContent = t("frames.sets.count", { count: set.frames.length });

        button.append(canvas, label, count);

        button.addEventListener("click", async () => {
            if (!this.#frameSets) return;
            if (this.#frameSets.isActive(set)) {
                this.#frameSets.disable();
            } else {
                button.disabled = true;
                await this.#frameSets.apply(set);
                button.disabled = false;
            }
            this.#markFrameSets();
        });

        const actions = document.createElement("span");
        actions.className = "frameset-actions";
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "frameset-action";
        edit.textContent = "✎";
        edit.title = t("frames.sets.edit");
        edit.setAttribute("aria-label", t("frames.sets.edit"));
        edit.addEventListener("click", event => {
            event.stopPropagation();
            this.#frameSets?.edit(set);
        });
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "frameset-action";
        remove.textContent = "×";
        remove.title = t("frames.sets.remove");
        remove.setAttribute("aria-label", t("frames.sets.remove"));
        remove.addEventListener("click", event => {
            event.stopPropagation();
            this.#frameSets?.store.remove(set.id);
        });
        const share = createShareButton("frame-set", () => ({
            name: set.name,
            sheet: set.sheet,
            frames: set.frames.map(f => ({ col: f.col, row: f.row })),
            ...(set.directional ? { directional: true } : {})
        }), "frameset-action");
        actions.append(share, edit, remove);

        item.append(button, actions);
        return { set, item, button, canvas, image: null, cell: null };
    }

    // Marks the set that is on in the game
    #markFrameSets() {
        for (const card of this.#frameSetCards) {
            const active = !!this.#frameSets?.isActive(card.set);
            card.button.classList.toggle("selected", active);
            card.button.setAttribute("aria-pressed", String(active));
        }
    }

    #drawFrameSetCard(card, tick) {
        if (!card.image || !card.cell) return;
        // A multi-directional set walks facing down (its row 3: steps 2-3-2-1)
        const frame = card.set.directional && card.set.frames.length === 12
            ? card.set.frames[6 + [1, 2, 1, 0][tick % 4]]
            : card.set.frames[tick % card.set.frames.length];
        const ctx = card.canvas.getContext("2d");
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, card.canvas.width, card.canvas.height);
        ctx.drawImage(
            card.image,
            frame.col * card.cell.width, frame.row * card.cell.height, card.cell.width, card.cell.height,
            0, 0, card.canvas.width, card.canvas.height
        );
    }

    #stopFrameSetAnimation() {
        if (this.#frameSetTimer !== null) {
            clearInterval(this.#frameSetTimer);
            this.#frameSetTimer = null;
        }
    }

    // The cards play their frames, unless "Animate" is off: then they show the first one
    #restartFrameSetAnimation() {
        this.#stopFrameSetAnimation();
        this.#frameSetTick = 0;
        for (const card of this.#frameSetCards) {
            this.#drawFrameSetCard(card, 0);
        }
        if (!this.#animationEnabled || this.#frameSetCards.length === 0) return;
        this.#frameSetTimer = setInterval(() => {
            this.#frameSetTick++;
            for (const card of this.#frameSetCards) {
                this.#drawFrameSetCard(card, this.#frameSetTick);
            }
        }, 133);
    }

    /**
     * Whether a sprite is one of the favorites (they are loaded first if the picker was not opened yet).
     */
    hasFavorite(gameId, sheet, index) {
        const run = this.#favoriteAdds.then(async () => {
            if (this.#favoritesGameId !== gameId) {
                this.#gameId = gameId;
                await this.#loadFavoritesFromServer();
            }
            return this.#favorites.has(`${sheet}:${index}`);
        });
        this.#favoriteAdds = run.catch(() => {});
        return run;
    }

    /** The favorite sprites, {sheet, index} (loaded first if the picker was not opened yet). */
    listFavorites(gameId) {
        const run = this.#favoriteAdds.then(async () => {
            if (this.#favoritesGameId !== gameId) {
                this.#gameId = gameId;
                await this.#loadFavoritesFromServer();
            }
            const favorites = [];
            for (const key of this.#favorites) {
                const split = key.lastIndexOf(":");
                const index = Number(key.slice(split + 1));
                if (split > 0 && Number.isInteger(index)) favorites.push({ sheet: key.slice(0, split), index });
            }
            return favorites;
        });
        this.#favoriteAdds = run.catch(() => {});
        return run;
    }

    /**
     * Adds a sprite to the favorites (one sent in the chat by another player).
     * Resolves with "added", or "exists" when it already was one.
     */
    addFavorite(gameId, sheet, index) {
        // One after the other: two quick adds must not each load the list and lose the other's
        const run = this.#favoriteAdds.then(() => this.#addFavorite(gameId, sheet, index));
        this.#favoriteAdds = run.catch(() => {});
        return run;
    }

    async #addFavorite(gameId, sheet, index) {
        if (!Number.isInteger(index) || index < 0 || index > 7 || typeof sheet !== "string" || !sheet) {
            throw new Error("Not a sprite");
        }
        // The favorites of the account, also when the picker was not opened yet
        this.#gameId = gameId;
        await this.#loadFavoritesFromServer();
        const key = `${sheet}:${index}`;
        if (this.#favorites.has(key)) return "exists";
        this.#favorites.add(key);
        this.#persistLocal();
        if (this.#getAccountId?.()) {
            try {
                await saveSpriteFavorite(gameId, sheet, index);
            } catch (error) {
                this.#favorites.delete(key);
                this.#persistLocal();
                throw error;
            }
        }
        if (!this.#elements.modal.hidden && this.#category === "favorites") {
            await this.#renderPage();
        }
        return "added";
    }

    #getFavoritesKey() {
        return `sprite-favorites:${this.#gameId}`;
    }

    async #loadFavoritesFromServer() {
        this.#favoritesGameId = this.#gameId;
        const accountId = this.#getAccountId?.();

        if (accountId) {
            try {
                const serverFavorites = await getSpriteFavorites(this.#gameId);
                const favorites = new Set(
                    serverFavorites.map(
                        (sprite) => `${sprite.sheet}:${sprite.spriteIndex}`
                    )
                );

                // The account keeps the favorites. The first time this browser meets an account,
                // the favorites it already has (picked before accounts kept them, or for another
                // account) are added to the account instead of being thrown away.
                let toUpload = [];
                if (this.#getFavoritesAccount() !== String(accountId)) {
                    this.#loadFavoritesLocal();
                    toUpload = [...this.#favorites].filter(
                        (key) => !favorites.has(key) && parseFavoriteKey(key)
                    );
                    for (const key of toUpload) {
                        favorites.add(key);
                    }
                }

                this.#favorites = favorites;
                this.#persistLocal();

                if (toUpload.length === 0) {
                    this.#setFavoritesAccount(accountId);
                } else {
                    // Not waited for: the picker opens at once
                    this.#uploadFavorites(accountId, toUpload);
                }
                return;
            } catch (error) {
                console.warn("Could not load sprite favorites from server", error);
            }
        }

        this.#loadFavoritesLocal();
    }

    async #uploadFavorites(accountId, keys) {
        try {
            for (const key of keys) {
                // Taken off the list in the meantime
                if (!this.#favorites.has(key)) continue;
                const { sheet, index } = parseFavoriteKey(key);
                await saveSpriteFavorite(this.#gameId, sheet, index);
            }
            this.#setFavoritesAccount(accountId);
        } catch (error) {
            // Tried again the next time the picker opens
            console.warn("Could not add the favorites of this browser to the account", error);
        }
    }

    // The account the favorites kept in this browser were last in step with
    #getFavoritesAccount() {
        try {
            return localStorage.getItem(`sprite-favorites-account:${this.#gameId}`);
        } catch {
            return null;
        }
    }

    #setFavoritesAccount(accountId) {
        try {
            localStorage.setItem(`sprite-favorites-account:${this.#gameId}`, String(accountId));
        } catch (_) {
            // localStorage unavailable: asked again the next time
        }
    }

    #loadFavoritesLocal() {
        try {
            const saved = JSON.parse(
                localStorage.getItem(this.#getFavoritesKey()) || "[]"
            );

            this.#favorites = new Set(
                saved.map((sprite) => `${sprite.sheet}:${sprite.index}`)
            );
        } catch {
            this.#favorites = new Set();
        }
    }

    #persistLocal() {
        try {
            localStorage.setItem(
                this.#getFavoritesKey(),
                JSON.stringify(
                    [...this.#favorites].map((key) => {
                        const separator = key.lastIndexOf(":");

                        return {
                            sheet: key.substring(0, separator),
                            index: Number(key.substring(separator + 1))
                        };
                    })
                )
            );
        } catch (_) {
            // localStorage unavailable; favorites live in memory only this session.
        }
    }

    #isFavorite(sheet, index) {
        return this.#favorites.has(`${sheet}:${index}`);
    }

    #updateFavoriteStar(star, isFavorite) {
        star.textContent = isFavorite ? "★" : "☆";
        star.classList.toggle("favorited", isFavorite);

        star.setAttribute(
            "aria-label",
            isFavorite
                ? t("sprite.favorite.remove")
                : t("sprite.favorite.add")
        );

        star.setAttribute("aria-pressed", String(isFavorite));
    }

    async #toggleFavorite(sheet, index, star) {
        const key = `${sheet}:${index}`;
        const wasFavorite = this.#favorites.has(key);
        let isFavorite = !wasFavorite;

        if (isFavorite) {
            this.#favorites.add(key);
        } else {
            this.#favorites.delete(key);
        }

        this.#persistLocal();
        this.#updateFavoriteStar(star, isFavorite);

        const accountId = this.#getAccountId?.();
        if (accountId) {
            try {
                if (isFavorite) {
                    await saveSpriteFavorite(this.#gameId, sheet, index);
                } else {
                    await removeSpriteFavorite(this.#gameId, sheet, index);
                }
            } catch (error) {
                console.warn("Could not sync sprite favorite to server", error);

                // Revert so local state stays consistent with the server.
                if (isFavorite) {
                    this.#favorites.delete(key);
                } else {
                    this.#favorites.add(key);
                }
                isFavorite = wasFavorite;
                this.#persistLocal();
                this.#updateFavoriteStar(star, isFavorite);
            }
        }

        // If we're viewing Favorites and the sprite was unfavorited,
        // remove only that sprite from the grid.
        if (this.#category === "favorites" && !isFavorite) {
            const item = star.closest(".sprite-item");

            const animation = this.#animations.find(
                (animation) => item?.contains(animation.canvas)
            );

            if (animation) {
                animation.stop();
                animation.canvas.remove();

                this.#animations = this.#animations.filter(
                    (current) => current !== animation
                );
            }

            item?.remove();

            this.#updatePagination();

            // Show empty message if necessary.
            if (!this.#elements.grid.querySelector(".sprite-item")) {
                const empty = document.createElement("p");
                empty.textContent = t("sprite.empty.favorites");
                this.#elements.grid.appendChild(empty);
            }
        }
    }

    #clearSearch() {
        if (this.#elements.sheetSearch) {
            this.#elements.sheetSearch.value = "";
        }
        this.#searchQuery = "";
        this.#pageIndex = 0;
        this.#updateSearchClear();
        this.#renderPage();
    }

    #updateSearchClear() {
        if (this.#elements.sheetSearchClear) {
            this.#elements.sheetSearchClear.hidden = !this.#elements.sheetSearch?.value;
        }
    }

    #spriteUrl(sprite) {
        return `/games/${encodeURIComponent(this.#gameId)}/CharSet/${sprite.filename}`;
    }

    #isKnownEmpty(sprite) {
        return this.#emptySlots.get(this.#spriteUrl(sprite))?.has(sprite.index) ?? false;
    }

    // Checks the sheets of these sprites; true when something new turned out empty
    async #checkEmptySlots(sprites) {
        const urls = [...new Set(sprites.map(sprite => this.#spriteUrl(sprite)))]
            .filter(url => !this.#emptySlots.has(url));
        if (!urls.length) {
            return false;
        }
        const results = await Promise.all(urls.map(url => findEmptySlots(url)));
        let changed = false;
        urls.forEach((url, i) => {
            this.#emptySlots.set(url, results[i]);
            changed ||= results[i].size > 0;
        });
        return changed;
    }

    // Checks every sheet in the background (a few at a time) so the page count becomes exact
    async #scanAllEmptySlots() {
        if (this.#emptyScanStarted) {
            return;
        }
        this.#emptyScanStarted = true;
        const pending = [...new Set(this.#items.map(sprite => this.#spriteUrl(sprite)))]
            .filter(url => !this.#emptySlots.has(url));
        let changed = false;
        const worker = async () => {
            while (pending.length) {
                const url = pending.shift();
                const empty = await findEmptySlots(url);
                this.#emptySlots.set(url, empty);
                changed ||= empty.size > 0;
            }
        };
        await Promise.all(Array.from({ length: 4 }, worker));
        if (changed && !this.#elements.modal.hidden && this.#category !== "frames") {
            this.#updatePagination();
        }
    }

    #populateGameSelect() {
        const select = this.#elements.gameSelect;
        if (!select) return;
        const previous = this.#selectedGame;
        select.replaceChildren();

        const currentOption = document.createElement("option");
        currentOption.value = "current";
        currentOption.textContent = t("sprite.game.current");
        select.appendChild(currentOption);

        const allOption = document.createElement("option");
        allOption.value = "all";
        allOption.textContent = t("sprite.game.all");
        select.appendChild(allOption);

        for (const game of this.#games) {
            if (!game?.id || game.id === this.#gameId) continue;
            const option = document.createElement("option");
            option.value = game.id;
            option.textContent = game.title || game.id;
            select.appendChild(option);
        }

        const validValues = new Set(Array.from(select.options, (opt) => opt.value));
        this.#selectedGame = validValues.has(previous) ? previous : "current";
        select.value = this.#selectedGame;
    }

    #getVisibleItems() {
        let items = this.#items.filter(sprite => !this.#isKnownEmpty(sprite));

        if (this.#category === "favorites") {
            items = items.filter(sprite =>
                sprite.source !== "custom" &&
                this.#isFavorite(sprite.sheet, sprite.index)
            );
        } else if (this.#category === "custom") {
            items = items.filter(sprite => sprite.source === "custom");
        }

        if (this.#category !== "custom") {
            if (this.#selectedGame === "current") {
                items = items.filter(sprite => sprite.source === "custom" || sprite.game === this.#gameId);
            } else if (this.#selectedGame !== "all") {
                items = items.filter(sprite => sprite.source !== "custom" && sprite.game === this.#selectedGame);
            }
        }

        const tokens = foldSheetName(this.#searchQuery.trim()).split(/\s+/).filter(Boolean);
        if (tokens.length > 0) {
            return items.filter(sprite => {
                const folded = foldSheetName(sprite.sheet);
                return tokens.every(token => folded.includes(token));
            });
        }

        return items;
    }

    #setCategory(category) {
        this.#guide?.close();
        const leavingOverrides = this.#category === "overrides" && category !== "overrides";
        this.#category = category;
        saveItem(SPRITE_CATEGORY_KEY, category);
        this.#pageIndex = 0;

        this.#elements.categoryAll.classList.toggle(
            "active", category === "all"
        );

        this.#elements.categoryFavorites.classList.toggle(
            "active", category === "favorites"
        );

        this.#elements.categoryCustom.classList.toggle(
            "active", category === "custom"
        );

        this.#elements.categoryFrames?.classList.toggle(
            "active", category === "frames"
        );

        this.#elements.categoryOverrides?.classList.toggle(
            "active", category === "overrides"
        );

        this.#setPaginationVisible(category !== "frames" && category !== "overrides");

        if (this.#elements.filterBar) {
            this.#elements.filterBar.hidden = category === "frames" || category === "overrides";
        }
        if (this.#elements.searchWrap) {
            this.#elements.searchWrap.hidden = category === "frames" || category === "overrides";
        }

        // Sprite Overrides: its panel instead of the grid (and without the picker's footer)
        const overrides = category === "overrides";
        this.#elements.grid.hidden = overrides;
        this.#elements.grid.closest(".sprite-dialog")?.classList.toggle("is-overrides-tab", overrides);
        if (leavingOverrides) {
            this.#overridesTab?.close();
        }

        this.#renderPage();
        if (overrides && !this.#elements.modal.hidden) {
            this.#overridesTab?.open();
        }
    }
}
