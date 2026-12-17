# Padel Tracker watch app (Garmin Connect IQ)

A Garmin Connect IQ **watch app** written in Monkey C. It talks to the Padel Tracker API with a bearer token. The main menu has **New match** (live scoring), **Leaderboard**, **My stats** and **Link watch**, which pairs the watch with an account; once paired the entry reads **Unlink**. **Sync (n)** follows while finished matches wait on the watch to be sent. **Live match** comes first while the linked user plays in a match scored on another watch (see [Live match entry](#live-match-entry)).

The player guide (install, link, score, sync, troubleshooting) and the Connect IQ Store checklist are in [docs/GARMIN.md](../docs/GARMIN.md).

Code and test rules: [GUIDELINES.md](../docs/agents/GUIDELINES.md#garmin-watch-app), [TESTING.md](../docs/agents/TESTING.md#garmin-watch-app-tests). Target devices and the minimum API level: [INSTRUCTIONS.md](../docs/agents/INSTRUCTIONS.md#target-devices) (the list in `manifest.xml` must match it).

## Layout

| Path | Contents |
|---|---|
| `manifest.xml` | App id, type `watch-app`, target devices, minimum API level 4.0.0, `Communications` permission |
| `monkey.jungle` | Build configuration (`source/` and `tests/` as source paths, `resources/`) |
| `source/` | Monkey C classes, one per file. `ServerConfig`, `MenuLayout` (positions of the main menu's entries) and `scoring/PadelMatch` (the scoring engine: points, games, sets, service, undo, save/restore) hold logic; `MainMenu`, `MainMenuDelegate` and `PlaceholderView` are UI |
| `source/api/` | `ApiClient` (the only code that calls the server), `ApiRequest` (one request and the token it was sent with), `ApiResult`, `ApiStatus` (response code mapping) and `TokenStore` (token, username and user id in `Application.Storage`) |
| `source/account/` | `Session` (forgets the linked account), `AccountIdLoader` (stores the linked user's id from `GET /api/me`) and `AccountPaths` |
| `source/pairing/` | `PairingFlow`, `PairingState` and `PairingPaths` (the pairing state machine and its server paths), `PairingController` (requests and poll timer), `AccountUnlink` (forgets the account on the watch), and the thin `LinkWatchView`, `LinkWatchDelegate`, `LinkWatchScreen` and `UnlinkConfirmationDelegate` (the Unlink confirmation) |
| `source/match/` | Live scoring: `MatchController` (points, undo, end, leave, discard, resume, the Save guard), `MatchSetup` (new-match options and, when linked, the players), `MatchStore` (the match and its players in `Application.Storage`), `ScoreFormat`, `MatchTeam`, `MatchEvent` and `MatchTiming` hold logic; `ScoreLayout` (layout maths shared with the live score screen), `MatchSetupMenu`, `SetupLineupDelegate` (Players at setup), `MatchView`, `MatchDelegate`, `MatchMenu`, `ResumeMenu`, `NewMatchMenu`, their delegates, `MatchScreens` and `MatchFeedback` (vibration) are UI |
| `source/live/` | Live match: `LivePublisher` (sends the live score while scoring, #192) and `LivePublishPaths` (its server paths); the main menu's Live match entry (#193): `LiveMatchEntry` and `LiveMatchList` (parse `GET /api/watch/live`), `LiveMatchLoader` (the request, cancelled like `BackgroundSync`) and `LiveListKeys`; the read-only live score screen (#194): `LiveScore` (parses `GET /api/watch/live/{id}` and puts the viewer's team first), `LiveScoreFlow` and `LiveScoreState` (screen states), `LiveScoreController` (poll timer and requests), `LiveScoreExit` (the 401 handler's close-then-pop order, #210) and `LiveScoreKeys` hold logic; `LiveScoreView`, `LiveScoreDelegate` and `LiveScoreScreen` are UI |
| `source/sync/` | Submitting matches: `WatchPlayer` (a player to pick, parses `GET /api/watch/players`), `PlayerCache` (that list in `Application.Storage`), `Lineup` (partner and opponents), `QueuedMatch` and `MatchQueue` (the matches waiting to be sent), `MatchPayload` (the `POST /api/matches` body), `MatchKey` (idempotency keys), `MatchSync` (sends the queue), `BackgroundSync` (the main menu's sync, cancelled when a menu entry is selected), `PlayerListLoader`, `SyncFormat`, `SyncKeys` and `SyncState` hold logic; `LineupMenu`, `PlayerPickerMenu`, `SyncView`, `QueueMenu`, `QueueEntryMenu`, their delegates and `SyncScreens` are UI |
| `source/stats/` | `WatchSummary` and `LeaderboardEntry` (parse `GET /api/watch/summary`), `SummaryCache` (last summary in `Application.Storage`), `SummaryFlow` and `StatsState` (screen states), `StatsFormat` (text and scroll helpers), `StatsController` (request and cache), the thin `StatsView`, `LeaderboardView`, `MyStatsView`, `StatsDelegate` and `StatsScreen`, and `StatsGlanceView` |
| `resources/` | Strings (`strings/stats.xml` holds those of the stats screens and the glance, `strings/sync.xml` those of saving and syncing matches, `strings/pairing.xml` those of linking and unlinking, `strings/live.xml` those of the Live match entry and the live score screen), launcher icon, `settings/properties.xml` and `settings/settings.xml` (the `serverUrl` setting) |
| `tests/` | Run No Evil unit tests (`(:test)` functions); `tests/support/` holds test-only helpers such as `FakeApiClient` |
| `ci/build-and-test.sh` | Builds for every device in the manifest and runs the tests in the simulator; used by CI and by `npm run test:garmin` (`scripts/garmin-test.sh`) |
| `ci/package.sh` | Builds the store package (`.iq`, release build for every device in the manifest) with a given developer key; used by the manual **Garmin release package** workflow (see [docs/GARMIN.md](../docs/GARMIN.md#building-the-store-package)) |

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

Without the SDK installed, run `npm run test:garmin` from the repository root instead. It only needs Docker: `scripts/garmin-test.sh` starts `dockerd` when no daemon answers, generates a throwaway developer key in a temporary directory (never in the repository, deleted afterwards), pulls the pinned image (see [Where the SDK comes from](#where-the-sdk-comes-from)) and runs `ci/build-and-test.sh` in it, like CI. It prints `Build <device>: OK` for every device, ends with `PASSED`, and exits non-zero when a build or a test fails. This is how agents test watch changes before a pull request is merged.

To build the `.iq` package for the Connect IQ Store: `ci/package.sh ~/garmin/developer_key.der` (writes `bin/PadelTracker.iq`). The store needs the owner's permanent key; see [docs/GARMIN.md](../docs/GARMIN.md#store-checklist).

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

**New match** opens the setup menu (`MatchSetupMenu`, title **New match**): **Start**, on a linked watch **Players** (`0/3` to `3/3`), **At 40-40** (Golden point or Advantage), **Sets** (Best of 3 or Best of 1) and **First serve** (Us or Them). Selecting an option switches its value. Scoring never waits for the network; on a linked watch with all three players chosen at setup, the score is sent to the server in the background (see [Live score](#live-score-192)) and the other players see it under [Live match](#live-match-entry).

### Players at setup (linked watch)

When the watch is linked (`TokenStore.isPaired()`), the menu also has **Players** after Start, showing how many are chosen (`2/3`). It replaces the menu with the Players screen of the Save flow (`LineupMenu`, the same `PlayerPickerMenu` with the cached list and the guests; `PlayerListLoader` refreshes the cache meanwhile), whose last entry is **Start** instead of Save match (`SetupLineupDelegate`); back returns to the menu with the players kept. **Start** on the menu begins the match only once all three are chosen (`MatchSetup.canStart()`), otherwise it opens Players. **Start** on Players always starts: before all three are chosen it has the sub-label **Players at Save**, and the match starts with the players chosen so far; the rest are asked at Save, and the match is not published live. Unlinked, the menu and the Save flow are as before.

At Start, the chosen players (if any) are stored with the match (`MatchStore.saveLineup()`, key `currentMatchLineup`, `SyncKeys.LINEUP_KEY`) with the account linked then (user id when known, and username), and cleared with the match (`MatchStore.clear()`, so also on Save and Discard). `MatchStore.lineup()` returns them (possibly incomplete: check `Lineup.isComplete()`) only while that account is linked, comparing ids when both are known and usernames otherwise, like `QueuedMatch.isOtherAccount()`; for another account or none it deletes them and returns null. `Session.forget()` (Unlink, `401`) deletes them too, keeping the match. Players chosen at setup are also not kept when the account changed before Start (`MatchSetup.chosenLineup()`). `MatchController.toQueued()` puts them in the `QueuedMatch`, so **Save** opens Players already filled, still editable.

### Live score (#192)

`MatchController.live` (`source/live/LivePublisher.mc`) sends the match to `POST /api/watch/live` with the match key (`MatchController.key`, the same `MatchStore.key()` the match is later submitted with, so the server drops the live match when the result is saved), the three players (`{"userId": id}` or a guest name) and the whole state: `points` (display values: `"0"`, `"15"`, `"30"`, `"40"`, `"AD"` for the team with advantage, tie-break points), `games`, `sets`, `server` (1 is Us, the scorer and the partner; 2 Them), `tieBreak` and `finished` (`PadelMatch.isFinished()`, or true while the match is stopped with **End match**, #212, so the viewers show the final score with the sets as they stood).

- It sends when the match screen opens (`MatchScreens.open()`/`replaceWith()`: start, resume, back from Players), after every point and undo, and once on **End match** (`finished` true; an undo of End match sends the match as in play again), and calls `POST /api/watch/live/end` on **Discard** (also from the resume prompt, and for the stored match that **Discard, start new** then **Start** replaces) and when **Save match** puts the match in the queue.
- Only when the watch is linked, a server URL is set and `MatchStore.lineup()` is complete (read each time, so an account change or a `401` stops it); otherwise it sends nothing.
- At most one request is in flight. While one is, only "the match changed" is kept; the state as it is then is sent when the answer arrives. A failure is dropped (the next change sends the whole state again). `409` (`Match already saved`) stops publishing. An end call that comes while a publish is in flight waits for it, so a late publish cannot bring the live match back. The final state of **End match** is not dropped by Save or Discard: when it waits behind a publish in flight, closing the screen (Save opening Players) and the end call keep it, it is sent when that publish is answered, and the end call follows its answer (point, final state, end). Both the final state and a waiting end call are sent only for the account they were kept under (the same token) and are dropped after the watch is linked to another account, and **Leave** drops it (the match may then be replaced and its live match ended; resuming publishes it again).
- Its `ApiClient` has no 401 handler: a `401` runs `Session.forget()` under the per-request token rule (#170) but never opens Link watch over the match, and the match stays stored.
- **Leave** and **Save** (opening Players) close it: nothing is published until the match screen opens again, and the client is cancelled once no request is in flight. A publish still on its way when it closes keeps its answer (which sends nothing while closed), so the end call of **Save match** goes out only after it and cannot be overtaken by it (#207). After the end call nothing is sent at all. No timers: requests happen only on score changes.

On the score screen the top half is "Us" and the bottom half "Them": points in large type, games in the current set and sets won, and a dot next to the serving team's points.

| Input | While playing | On the result screen |
|---|---|---|
| UP, or tap the top half | Point for Us | (nothing) |
| DOWN, or tap the bottom half | Point for Them | (nothing; a tap saves) |
| BACK | Undo the last point | Undo the last point (or End match) and return to scoring |
| START | Match menu: Undo, End match, Leave, Discard | Save: choose the players and submit (see below) |
| Long-press UP (MENU), or a long touch | Match menu | Match menu: Undo, Leave, Discard |

Swipes are ignored, so a swipe cannot score. The watch vibrates briefly for a point and longer for a game, set or match (unless vibration is off). For 1.5 seconds after the match ends (match point or End match) the result screen ignores Save, so a quick second tap after the match point does not save it (`MatchTiming.RESULT_GUARD_MS`).

The match is saved with `MatchStore` after every change. **Leave** in the match menu returns to the main menu and keeps the match. When the app starts with a stored match it asks **Resume** or **Discard** (back keeps it for later). **New match** while a match is stored asks the same (**Resume** or **Discard, start new**) instead of overwriting it; back keeps it. After **Discard, start new** the stored match is replaced only when **Start** is pressed on the setup screen, so back there still keeps it.

## Saving a match

**Save** on the result screen opens **Players** (filled with the players chosen at setup, if any): pick the **Partner**, **Opponent 1** and **Opponent 2**. The list is the one from `GET /api/watch/players` (up to 20, the players you play with most first), kept per account in `Application.Storage` (key `watchPlayers`) so it also works offline; the screen asks for a fresh list each time it opens. **Guest 1** to **Guest 3** follow for people who are not in the list: they are sent as names, and the server finds the player of that name or creates a guest. You are the linked user, sent by user id like the other known players (`{"userId": id}`; never by name, which on old data could find a guest whose name differs only in letter case). A player picked twice moves to the new position. Back returns to the result screen with the match kept.

**Save match** builds the `POST /api/matches` body (`team1_player1` you, `team1_player2` the partner, `team2_*` the opponents, `team1_sets` and `team2_sets` the sets each team won), puts the match in a queue in `Application.Storage` (key `matchQueue`) and sends it with its `Idempotency-Key`. The key (`MatchKey`, "w" and 32 hex digits) is made once when the match starts and stored with it (`currentMatchKey`), so every retry of a match sends the same key and the server records it once; a retry that finds it already recorded (`200`) counts as saved.

- **Saved**: the server recorded it and it left the queue.
- **Saved on watch, will sync**: no connection, a server error or no server set. It stays in the queue and is sent again when the app starts (on the main menu) and from **Sync (n)**. Without a linked account it says so; it is sent once the watch is linked.
- **Not saved: <reason>**: the server refused it (a `4xx` other than `401`, `408` and `429`, for example two identical players). It stays under **Sync (n)**, marked with the reason, and is never sent again on its own: pick **Change players** (Save match sends it again) or **Discard**. Change players is offered only for refused matches: a waiting match may already be recorded with its answer lost, and resending it would keep the old players.

The queue holds at most 25 matches (`SyncKeys.MAX_QUEUE`). When it is full, Save match says "Sync queue full. Sync first." and keeps the match on the watch (still stored, so it is offered again) until a sync makes room.

A `401` while saving or loading players clears the token and opens **Link watch**, as on the stats screens. A `401` and **Unlink** (after its confirmation) both forget the cached player list; the queued matches are kept. **Sync (n)** lists the queued matches (`2-1 vs Cy, Guest 1`, Waiting, Other account or the refusal reason) with **Send now** on top.

The sync started on the main menu (`BackgroundSync`) is cancelled as soon as a menu entry is selected, before its screen opens (a match screen included): `MainMenuDelegate.onSelect()` goes through `BackgroundSync.cancelThenOpen()` for every entry, so this does not depend on `MainMenu.onHide()` firing when a screen opens over the native menu, which the simulator cannot show for a real watch (#172). `MainMenu.onHide()` cancels it again as a second line of defence, for example when the app leaves the menu; cancelling twice does nothing. The sync starts again where it did before (`SyncScreens.syncInBackground()`: when the app starts, and when the resume prompt gives way to the menu). Its answer is then dropped: a late `401` still forgets the account, but no longer switches the screen to **Link watch** in the middle of a match. A match whose answer was dropped stays queued and is sent again later with the same key.

### Matches and accounts

Each queued match records the account that was linked when it was saved (user id and username, `QueuedMatch.accountId` / `accountName`), and is only sent as that account. After **Unlink** (or a `401`) and linking a **different** account, its matches are not sent: **Sync (n)** marks them **Other account**, their menu offers only **Discard**, and a sync that skipped them says so. Linking the same account again sends them as usual.

Matches queued by a version from before #156 carry no account. On the first start after the update (`MatchQueue.bindLegacyMatches()`, called from `PadelTrackerApp.getInitialView()`, once; `SyncKeys.LEGACY_BOUND_KEY` records that it ran), every queued match without an account is bound to the username that is still linked (and its user id when the watch already knows it), on the assumption that they were saved while that account was linked (#167). Matches bound to an account are left alone. When no account is linked at that start, they stay unbound.

A match that still has no account (saved while the watch was not linked, or queued before the update while no account was linked at its first start) is bound to the first account that sends it, just before it is sent, and from then on belongs to that account. A match saved while the account's id was not known yet is bound by username and gets the id when it is sent.

The linked user's id comes from `GET /api/me` (which accepts the device token): it is fetched right after linking and, if it is still missing (a watch linked before #156, or no connection then), by the next sync before it sends anything. Without it the matches wait. `GET /api/me` answers `200 {"user": null}` (not `401`) for a token it cannot read, for example an expired one; the sync treats that like a `401` (`ApiClient.forgetAccount()`): it forgets the account, opens **Link watch** and ends unlinked, keeping the matches (#167). Linking stores a new token and deletes the previous id; `Session.forget()` deletes it too.

## Live match entry

When the watch is linked and a server URL is set, `MainMenu.onShow()` asks `GET /api/watch/live` (#190) through `LiveMatchLoader`. When the list has a valid item, **Live match** is the first entry, with the scorer's name as sub-label; with several matches the newest (the first valid item) is used, and malformed items are skipped (`LiveMatchList`). The entry stays until the answer arrives (but only for the link it was read for: after linking again, even after a `401` elsewhere, it is hidden until a new answer) and goes away when the list is empty, the request fails, the answer is a `401` or the watch is unlinked. The server never lists the scorer's own match, so the watch adds no filter. The entry's item id is the `LiveMatchEntry`, which carries the match id; selecting it opens the [live score screen](#live-score-screen-194).

The request follows the background sync's rule: `MainMenuDelegate.onSelect()` cancels it before any screen opens and `MainMenu.onHide()` cancels it again, so a late answer or `401` changes nothing on another screen (a late `401` still forgets the account, like every `401` for the stored token). Its client has no `401` handler: a `401` while the menu shows forgets the account and refreshes the menu, which then reads **Link watch**, without opening a second Link watch screen next to the background sync's. Menu2 cannot insert an entry, so when Live match appears it and the other entries are appended and only then the old entries deleted (the menu is never empty). `MenuLayout` gives the positions of Link watch / Unlink and Sync (n), one lower while Live match shows, and where the focus moves (`moveFocus()`) so the entry that had it keeps it when Live match comes or goes, kept within the menu (`clampFocus()`) when Sync (n) goes away. Menu2 cannot report its focus, so the menu takes the last selected entry (the first one at start); scrolling without selecting is not seen.

### Live score screen (#194)

Selecting **Live match** opens `LiveScoreView` (`LiveScoreScreen.open()`) for the entry's match id. It is laid out like the scoring screen, with the same layout maths (`ScoreLayout`, shares of the screen size, so it works on round and rectangular watches): the viewer's team on top with `US` next to its points, the other team below with `THEM`, points in large type, games and sets under them and a dot next to the serving team. `LiveScore` reads `GET /api/watch/live/{id}` (#190) and swaps points, games, sets and the server when `myTeam` is 2, so the viewer is always on top. A **LIVE** marker at the top (red while the score is live, grey while loading, not current, finished or ended) and a status line at the bottom (**View only**) tell it apart from the scoring screen.

- **Read only**: UP, DOWN, START, MENU, taps and long touches do nothing and send nothing (`LiveScoreDelegate`). BACK closes the screen and returns to the main menu.
- **Polling** (`LiveScoreController`): one request when the screen opens, then one repeating 10-second timer (`LiveScoreKeys.POLL_MS`). At most one request is in flight: a tick that comes while one waits sends nothing, so a slow answer never stacks requests. BACK closes the screen (`cancel()`): it stops the timer and drops the request's callback and the `401` handler (`ApiClient.cancel()`), so nothing is sent or drawn afterwards. When another screen covers it (`onHide()`), `pause()` stops the timer and the request the same way but keeps the state and the last score; a tick that was already due sends nothing. When it shows again, `resume()` asks again with a new client, showing the kept score as not current until a fresh one arrives, but only while the match was still being followed: a finished or ended match is not asked again. If the account was forgotten or changed while it was hidden (for example a `401` that arrived then), it returns to the main menu instead: not from inside `onShow()` (changing the view stack there behaves differently across firmware) but from a one-shot 50 ms timer (`LiveScoreKeys.LEAVE_DELAY_MS`) that `onHide()` and `close()` cancel (#210). If the server URL was cleared while it was hidden, a match still being followed shows the no-server message instead of a red LIVE marker with nothing asking; it starts asking again when the screen shows with a server URL set. A finished or ended match keeps its screen.
- **States** (`LiveScoreFlow`, `LiveScoreState`): **Loading live score...** until the first answer; the live score; **connection lost** (no connection, a server error or an unreadable body): the last score stays with **Not current, retrying...** (**Connection lost. Retrying...** before any score), and polling goes on; **finished** (`finished` true, also after **End match** on the scoring watch, #212): the result in sets (`2-1`, with **You won** or **They won** only when one team has more sets, and **Final score**), since the scorer's watch resets games after each set, and polling stops; **ended** (`404`): **Match ended. It is no longer live.** and polling stops.
- **`401`**: the screen's `ApiClient` forgets the account (`Session.forget()`) and its handler (`LiveScoreScreen.onUnauthorized()`, built with the view's `close()`) first closes the view (`LiveScoreExit`: cancels the controller, which drops the timer, the request's callback and the 401 handler, so the view-controller cycle is broken even on a firmware that runs `onHide` inside `popView`) and then pops the screen (#210), so the main menu shows again and reads **Link watch**. Per-request token rule (#169, #170): a `401` for an older token changes nothing, and any answer to a request sent with another token than the stored one is dropped; the next tick asks with the stored token.

## Linking the watch

**Link watch** calls `POST /api/device/code` and shows a six-character code (split as `ABC-234`) with `Open <server>/link`. On that page, logged in, the user types the code. Meanwhile the watch polls `POST /api/device/token` every `interval` seconds (5 by default): `428` keeps it waiting, `400` with `slow_down` keeps it waiting and adds 5 seconds to the interval for the rest of the attempt, `410` or `404` shows that the code expired, and `200` stores the token and username with `Application.Storage` and shows `Linked as <username>`; the watch then asks `GET /api/me` for the user's id and stores it. The watch also stops polling and shows that the code expired once the `expires_in` seconds of the code have passed. Three failed polls in a row (no connection or a `5xx`) end the attempt. A `429` on the code request shows "Too many attempts, try again later"; the watch cannot read `Retry-After` (Connect IQ does not pass response headers on), so it does not retry by itself. Select (start) tries again, back cancels.

`ApiClient` sends `Authorization: Bearer <token>` once paired and maps every response to success, unauthorized (`401`), no connection (negative Connect IQ codes) or server error. On a `401` it clears the stored token and the cached stats summary and calls its `onUnauthorized` handler; screens that call the API pass `LinkWatchScreen.onUnauthorized`, which shows the Link watch screen. It does so only while the stored token is still the one the request was sent with (or none is stored any more): a `401` that answers a request made with an older token, after the watch was unlinked and linked again, leaves the newer link alone, opens no screen, and a sync that gets it just waits (#167). Each request keeps the token it was sent with (`ApiRequest`), so this holds even when the same client sent a newer request with the new token before the old answer arrived (#169). A screen that closes calls `ApiClient.cancel()`, which drops the response callback and the `401` handler, so a late response cannot open Link watch over another screen (a late `401` still clears the token and the cache, when its token is still the stored one). **Unlink** asks "Unlink this watch?" first and, on yes, forgets the token on the watch only: a device token cannot revoke itself (`DELETE /api/devices/[id]` needs a web session), so the device stays listed for the user until they revoke it from a web session or it expires. The token is never logged or shown.

If `serverUrl` is empty, the screen shows "Set the server in Garmin Connect".

`Session.forget()` (`source/account/Session.mc`) is the one place that forgets the linked account on the watch; the `401` path of `ApiClient` and **Unlink** both call it. It deletes the token, the username and the user id, the cached stats summary, the cached player list and the players chosen for the current match. It keeps the queued matches (unsent matches exist nowhere else; each remembers its account, see [Matches and accounts](#matches-and-accounts)) and the match being played, which belongs to no account (only its players are dropped). When a new cache that belongs to the account is added, clear it there.

## Leaderboard, My stats and the glance

**Leaderboard** and **My stats** call `GET /api/watch/summary` with the device token. Leaderboard lists the top 10 (`#. name · points`); up and down (or swipes) scroll it and the linked player's row is highlighted (matched by username, allowing for names the server shortens, or else by rank and points when exactly one row has them and every player with that rank is listed; a tie at the last rank of a full top 10 highlights nothing). My stats shows rank (or "No rank" before the first match), points, matches played, and wins, draws and losses.

Every summary that arrives is kept in `Application.Storage` (key `watchSummary`) with the username it belongs to and the time it arrived. While loading, the screens show the cached summary with "Updating..."; when the request fails they keep showing it with its age ("Offline, 5 min old"), and select tries again. Without a cache they show "No connection" or "Server error". A cache saved for another account is ignored, and Unlink or a `401` deletes it. While the watch is not linked, both screens say so and select opens **Link watch**. Without a server URL they ask for one, even when a cache exists.

On devices with glances, the glance (`StatsGlanceView`, `(:glance)` code with `scope="glance"` strings) shows rank and points from that cache; a glance cannot make web requests, so the values are those of the last time a stats screen loaded. Devices without glances build the same code and never show it.

## CI

The **Garmin watch app** job in `.github/workflows/ci.yml` runs on pull requests that change `garmin/` or the workflow. It generates a throwaway developer key with `openssl` (never stored), builds the app with `monkeyc` for every device in `manifest.xml` and runs the unit tests in the simulator on `fenix7`.

### Where the SDK comes from

The job runs inside the public Docker image [`ghcr.io/matco/connectiq-tester`](https://github.com/matco/connectiq-tester) (the image behind the [matco/action-connectiq-tester](https://github.com/matco/action-connectiq-tester) GitHub Action). It bundles the Connect IQ SDK, the device files, the fonts and the simulator, so CI needs no Garmin account and no secrets.

- Pinned version: tag `v2.11.0`, by digest `sha256:802009faf9d65f4c321c059038272e027a79b120cf932abbb00856ae7cc4204f` (Connect IQ SDK 9.3.0, device files from 2026-11-19). To upgrade, pick a newer tag, look up its digest and update `CIQ_IMAGE` in the workflow and in `scripts/garmin-test.sh` (`tests/scripts/garmin-test.test.ts` fails while the two differ).
- Licence: the image's scripts are public domain (the Unlicense). The SDK, device files and fonts inside it are Garmin's property, under the [Connect IQ SDK licence agreement](https://developer.garmin.com/connect-iq/sdk/); the maintainer republishes them for testing. We only use them to build and test this app in CI. If the owner prefers to use only an SDK they downloaded themselves, replace the image with one built from that download.
