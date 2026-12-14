# Padel Tracker watch app (Garmin Connect IQ)

A Garmin Connect IQ **watch app** written in Monkey C. It talks to the Padel Tracker API with a bearer token. The main menu has **New match** (live scoring), **Leaderboard**, **My stats** and **Link watch**, which pairs the watch with an account; once paired the entry reads **Unlink**.

Code and test rules: [GUIDELINES.md](../docs/agents/GUIDELINES.md#garmin-watch-app), [TESTING.md](../docs/agents/TESTING.md#garmin-watch-app-tests). Target devices and the minimum API level: [INSTRUCTIONS.md](../docs/agents/INSTRUCTIONS.md#target-devices) (the list in `manifest.xml` must match it).

## Layout

| Path | Contents |
|---|---|
| `manifest.xml` | App id, type `watch-app`, target devices, minimum API level 4.0.0, `Communications` permission |
| `monkey.jungle` | Build configuration (`source/` and `tests/` as source paths, `resources/`) |
| `source/` | Monkey C classes, one per file. `ServerConfig` and `scoring/PadelMatch` (the scoring engine: points, games, sets, service, undo, save/restore) hold logic; `MainMenu`, `MainMenuDelegate` and `PlaceholderView` are UI |
| `source/api/` | `ApiClient` (the only code that calls the server), `ApiResult`, `ApiStatus` (response code mapping) and `TokenStore` (token and username in `Application.Storage`) |
| `source/pairing/` | `PairingFlow`, `PairingState` and `PairingPaths` (the pairing state machine and its server paths), `PairingController` (requests and poll timer), and the thin `LinkWatchView`, `LinkWatchDelegate` and `LinkWatchScreen` |
| `source/match/` | Live scoring: `MatchController` (points, undo, end, leave, discard, resume, the Save guard), `MatchSetup` (new-match options), `MatchStore` (the match in `Application.Storage`), `ScoreFormat`, `MatchTeam`, `MatchEvent` and `MatchTiming` hold logic; `MatchSetupMenu`, `MatchView`, `MatchDelegate`, `MatchMenu`, `ResumeMenu`, `NewMatchMenu`, their delegates, `MatchScreens` and `MatchFeedback` (vibration) are UI |
| `source/stats/` | `WatchSummary` and `LeaderboardEntry` (parse `GET /api/watch/summary`), `SummaryCache` (last summary in `Application.Storage`), `SummaryFlow` and `StatsState` (screen states), `StatsFormat` (text and scroll helpers), `StatsController` (request and cache), the thin `StatsView`, `LeaderboardView`, `MyStatsView`, `StatsDelegate` and `StatsScreen`, and `StatsGlanceView` |
| `resources/` | Strings (`strings/stats.xml` holds those of the stats screens and the glance), launcher icon, `settings/properties.xml` and `settings/settings.xml` (the `serverUrl` setting) |
| `tests/` | Run No Evil unit tests (`(:test)` functions); `tests/support/` holds test-only helpers such as `FakeApiClient` |
| `ci/build-and-test.sh` | Builds for every device in the manifest and runs the tests in the simulator; used by CI |

## Building on a developer machine

1. Install the [Connect IQ SDK Manager](https://developer.garmin.com/connect-iq/sdk/), sign in with a Garmin account, and download an SDK (CI uses 9.3.0) plus the device files for the target devices. Visual Studio Code with the **Monkey C** extension is the easiest editor.
2. Create a developer key once and keep it outside the repository (`*.der` and `*.pem` are git-ignored, but never commit a key anyway):

   ```sh
   openssl genrsa -out ~/garmin/developer_key.pem 4096
   openssl pkcs8 -topk8 -inform PEM -outform DER -nocrypt \
     -in ~/garmin/developer_key.pem -out ~/garmin/developer_key.der
   ```

3. Build for one device, from this folder:

   ```sh
   monkeyc -f monkey.jungle -d fenix7 -o bin/PadelTracker.prg -y ~/garmin/developer_key.der
   ```

4. Run it in the simulator: start `connectiq` (the simulator), then `monkeydo bin/PadelTracker.prg fenix7`.
5. Run the unit tests: build with `-t` added to the `monkeyc` command, then `monkeydo bin/PadelTracker.prg fenix7 -t`. The last line of the output is `PASSED` or `FAILED`.

To build and test everything the way CI does: `ci/build-and-test.sh ~/garmin/developer_key.der fenix7` (needs `Xvfb`, or drop it and run with a real display).

Build output goes to `bin/` and is git-ignored, like `*.prg` and `*.iq`.

## Sideloading on a watch

1. Build for your watch's device id (see `manifest.xml`), for example `-d fr965`.
2. Connect the watch over USB. It shows up as a drive (on newer models use an MTP tool such as OpenMTP on macOS).
3. Copy the `.prg` file to `GARMIN/APPS/` on the watch and disconnect it. The app appears in the watch's app list.

A sideloaded app cannot be configured from Garmin Connect; for the settings below, test in the simulator (**File > Edit Persistent Storage > Edit Application.Properties data**) or install through the Connect IQ store (beta app).

## Setting the server URL

The app never hardcodes a server. It reads the `serverUrl` setting (`ServerConfig.serverUrl()`), for example `https://padel.example.com`; trailing slashes are removed.

- **Installed from the Connect IQ store:** open the Garmin Connect app on the phone, go to the watch, **Activities & Apps** (or **Connect IQ Apps**), **Padel Tracker**, **Settings**, and fill in **Server URL**.
- **Simulator:** **File > Edit Persistent Storage > Edit Application.Properties data**, or **Settings > App Settings Editor** in the SDK's tools.

## Scoring a match

**New match** opens a menu: **Start**, **At 40-40** (Golden point or Advantage), **Sets** (Best of 3 or Best of 1) and **First serve** (Us or Them). Selecting an option switches its value. No network is used.

On the score screen the top half is "Us" and the bottom half "Them": points in large type, games in the current set and sets won, and a dot next to the serving team's points.

| Input | While playing | On the result screen |
|---|---|---|
| UP, or tap the top half | Point for Us | (nothing) |
| DOWN, or tap the bottom half | Point for Them | (nothing; a tap saves) |
| BACK | Undo the last point | Undo the last point (or End match) and return to scoring |
| START | Match menu: Undo, End match, Leave, Discard | Save (placeholder: clears the match until the submit flow, #100) |
| Long-press UP (MENU), or a long touch | Match menu | Match menu: Undo, Leave, Discard |

Swipes are ignored, so a swipe cannot score. The watch vibrates briefly for a point and longer for a game, set or match (unless vibration is off). For 1.5 seconds after the match ends (match point or End match) the result screen ignores Save, so a quick second tap after the match point does not save it (`MatchTiming.RESULT_GUARD_MS`).

The match is saved with `MatchStore` after every change. **Leave** in the match menu returns to the main menu and keeps the match. When the app starts with a stored match it asks **Resume** or **Discard** (back keeps it for later). **New match** while a match is stored asks the same (**Resume** or **Discard, start new**) instead of overwriting it; back keeps it. After **Discard, start new** the stored match is replaced only when **Start** is pressed on the setup screen, so back there still keeps it.

## Linking the watch

**Link watch** calls `POST /api/device/code` and shows a six-character code (split as `ABC-234`) with `Open <server>/link`. On that page, logged in, the user types the code. Meanwhile the watch polls `POST /api/device/token` every `interval` seconds (5 by default): `428` keeps it waiting, `410` or `404` shows that the code expired, and `200` stores the token and username with `Application.Storage` and shows `Linked as <username>`. The watch also stops polling and shows that the code expired once the `expires_in` seconds of the code have passed. Three failed polls in a row (no connection or a `5xx`) end the attempt. A `429` on the code request shows "Too many attempts, try again later"; the watch cannot read `Retry-After` (Connect IQ does not pass response headers on), so it does not retry by itself. Select (start) tries again, back cancels.

`ApiClient` sends `Authorization: Bearer <token>` once paired and maps every response to success, unauthorized (`401`), no connection (negative Connect IQ codes) or server error. On a `401` it clears the stored token and the cached stats summary and calls its `onUnauthorized` handler; screens that call the API pass `LinkWatchScreen.onUnauthorized`, which shows the Link watch screen. A screen that closes calls `ApiClient.cancel()`, which drops the response callback and the `401` handler, so a late response cannot open Link watch over another screen (a late `401` still clears the token and the cache). **Unlink** asks "Unlink this watch?" first and, on yes, forgets the token on the watch only: a device token cannot revoke itself (`DELETE /api/devices/[id]` needs a web session), so the device stays listed for the user until they revoke it from a web session or it expires. The token is never logged or shown.

If `serverUrl` is empty, the screen shows "Set the server in Garmin Connect".

## Leaderboard, My stats and the glance

**Leaderboard** and **My stats** call `GET /api/watch/summary` with the device token. Leaderboard lists the top 10 (`#. name · points`); up and down (or swipes) scroll it and the linked player's row is highlighted (matched by username, allowing for names the server shortens, or else by rank and points when exactly one row has them and every player with that rank is listed; a tie at the last rank of a full top 10 highlights nothing). My stats shows rank (or "No rank" before the first match), points, matches played, and wins, draws and losses.

Every summary that arrives is kept in `Application.Storage` (key `watchSummary`) with the username it belongs to and the time it arrived. While loading, the screens show the cached summary with "Updating..."; when the request fails they keep showing it with its age ("Offline, 5 min old"), and select tries again. Without a cache they show "No connection" or "Server error". A cache saved for another account is ignored, and Unlink or a `401` deletes it. While the watch is not linked, both screens say so and select opens **Link watch**. Without a server URL they ask for one, even when a cache exists.

On devices with glances, the glance (`StatsGlanceView`, `(:glance)` code with `scope="glance"` strings) shows rank and points from that cache; a glance cannot make web requests, so the values are those of the last time a stats screen loaded. Devices without glances build the same code and never show it.

## CI

The **Garmin watch app** job in `.github/workflows/ci.yml` runs on pull requests that change `garmin/` or the workflow. It generates a throwaway developer key with `openssl` (never stored), builds the app with `monkeyc` for every device in `manifest.xml` and runs the unit tests in the simulator on `fenix7`.

### Where the SDK comes from

The job runs inside the public Docker image [`ghcr.io/matco/connectiq-tester`](https://github.com/matco/connectiq-tester) (the image behind the [matco/action-connectiq-tester](https://github.com/matco/action-connectiq-tester) GitHub Action). It bundles the Connect IQ SDK, the device files, the fonts and the simulator, so CI needs no Garmin account and no secrets.

- Pinned version: tag `v2.11.0`, by digest `sha256:802009faf9d65f4c321c059038272e027a79b120cf932abbb00856ae7cc4204f` (Connect IQ SDK 9.3.0, device files from 2026-11-19). To upgrade, pick a newer tag, look up its digest and update `CIQ_IMAGE` in the workflow.
- Licence: the image's scripts are public domain (the Unlicense). The SDK, device files and fonts inside it are Garmin's property, under the [Connect IQ SDK licence agreement](https://developer.garmin.com/connect-iq/sdk/); the maintainer republishes them for testing. We only use them to build and test this app in CI. If the owner prefers to use only an SDK they downloaded themselves, replace the image with one built from that download.
