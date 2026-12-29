// Volume sliders of the footer menu (Master / BGM / SFX).
//
// They use the same stored values as the game: the engine reads and writes the
// same localStorage keys (multiplayer/settings.cpp), shows them in its
// multiplayer settings menu and calls onVolumeChange when they change in game.

export const VOLUME_KEYS = {
	master: "MultiplayerSettings[Master volume]",
	bgm: "MultiplayerSettings[BGM volume]",
	sfx: "MultiplayerSettings[Game SFX volume]"
};

export function clampVolume(value) {
	const number = Math.round(Number(value));
	return Number.isFinite(number) ? Math.min(100, Math.max(0, number)) : 100;
}

export function readVolumes(storage = globalThis.localStorage) {
	const volumes = {};
	for (const [name, key] of Object.entries(VOLUME_KEYS)) {
		let stored = null;
		try {
			stored = storage?.getItem(key) ?? null;
		} catch {
			stored = null;
		}
		volumes[name] = stored === null ? 100 : clampVolume(Number.parseInt(stored, 10));
	}
	return volumes;
}

export function saveVolumes(volumes, storage = globalThis.localStorage) {
	for (const [name, key] of Object.entries(VOLUME_KEYS)) {
		try {
			storage?.setItem(key, String(volumes[name]));
		} catch {
			// Storage unavailable: the values only last for this page
		}
	}
}

// sliders: { master, bgm, sfx } range inputs; values: { master, bgm, sfx } elements
// showing the number. getPlayer returns the engine module once it is running.
export function setupVolumeControl(sliders, values, getPlayer, api) {
	let volumes = readVolumes();

	function show() {
		for (const name of Object.keys(VOLUME_KEYS)) {
			if (sliders[name]) sliders[name].value = String(volumes[name]);
			if (values[name]) values[name].textContent = String(volumes[name]);
		}
	}

	for (const name of Object.keys(VOLUME_KEYS)) {
		sliders[name]?.addEventListener("input", () => {
			volumes = { ...volumes, [name]: clampVolume(sliders[name].value) };
			if (values[name]) values[name].textContent = String(volumes[name]);
			saveVolumes(volumes);
			getPlayer()?.setVolumes?.(volumes.master, volumes.bgm, volumes.sfx);
		});
	}

	// Changed in game (multiplayer settings or the engine's own settings)
	if (api) {
		api.onVolumeChange = (master, bgm, sfx) => {
			volumes = { master: clampVolume(master), bgm: clampVolume(bgm), sfx: clampVolume(sfx) };
			show();
		};
	}

	show();
}
