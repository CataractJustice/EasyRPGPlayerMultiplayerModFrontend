# EasyRPG Multiplayer Frontend

This folder contains the web frontend for EasyRPG Multiplayer.

It is intended to be served by the [EasyRPGPlayerMultiplayerModServer](https://github.com/MeQ21/EasyRPGPlayerMultiplayerModServer) backend, which handles HTTP routing, static assets, WebSocket multiplayer, and player counts.

## Important URL scheme

When served by the backend, games have their own dedicated pages:

```
https://example.com/                  -> Game selection page
https://example.com/yumenikki/      -> Yume Nikki player page
https://example.com/<game-name>/    -> Player page for that game
```

The game selection page is `index.html`. It does **not** load or initialize the EasyRPG player.

The player page is `game.html`. It initializes the player for the game discovered from the URL path (with `?game=` still supported as a fallback).

Mobile browsers are automatically served the touch-first page at `/<game-name>/`. It wraps the regular game page so the same chat, account, save-file, and sprite features remain available from the mobile menu. Account menus and dialogs are touch-friendly, and touch controls hide while they are open. Screenshot buttons on desktop and mobile download the current game canvas as a PNG. In regular desktop mode, screenshot and fullscreen actions appear in an opaque, theme-matched 3x3 grid beside the chat's game information; integrated chat keeps them over the game. Fullscreen keeps the web chat visible beside the 4:3 game pane. The mobile page can also be opened explicitly at `/mobile-game.html?game=<game-name>`. The mobile menu lets players individually add number and Shift buttons beside A/B; adding `?test-play` also shows F, G, and Ctrl debug controls beside them.

## Game folder layout

Place game folders under `frontend/games/`:

```
frontend/games/
  gamename/
    gamefiles/...
    meta.json
    maps.json
    daily-quest-exclusions.json
```

You can optionally add a `meta.json` inside a game folder to override the picker display:

```json
{
  "title": "My Fancy Game",
  "description": "A short tagline."
}
```

`maps.json` supplies map names (and optional wiki URLs) for quest destinations.
Maps without a non-empty name are not included in daily quests. To omit
additional maps for one game, add their IDs to that game's optional
`daily-quest-exclusions.json`:

```json
{
  "excludeMapIds": [1, 25, 300]
}
```

## Generating the game list

After adding/removing games, regenerate `frontend/games/games.json`:

```bash
cd frontend
node build-games-json.js
```

This JSON file is read by `gamepicker.js` to render the picker cards. The backend discovers available game routes from the same directory, so the generated list and backend routing stay in sync.

## Configuration

Edit `frontend/src/settings.js` or set global window variables before the scripts load:

```html
<script>
  window.__SERVER_URL__ = "wss://example.com";
  window.__API_BASE_URL__ = "https://example.com";
</script>
```

By default the frontend auto-detects the current origin for both WebSocket and REST API calls.
