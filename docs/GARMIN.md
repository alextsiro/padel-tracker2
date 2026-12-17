# Padel Tracker on a Garmin watch

The Padel Tracker watch app keeps the score of a padel match on your wrist, then sends the result to your Padel Tracker account. While you play, the other players can follow the score on their own linked watches (**Live match**). It also shows the leaderboard and your own stats.

This guide is for players and for whoever runs the server: what you need, how to install the app, link it to your account, score a match, and what to do when something goes wrong. The last part is the checklist for publishing the app in the Connect IQ Store.

Developer details (code layout, building, tests, CI) are in [garmin/README.md](../garmin/README.md).

## Contents

- [What you need](#what-you-need)
- [The server must be on HTTPS](#the-server-must-be-on-https)
- [Supported watches](#supported-watches)
- [Installing the app](#installing-the-app)
- [Setting the server URL](#setting-the-server-url)
- [Linking the watch to your account](#linking-the-watch-to-your-account)
- [Scoring a match](#scoring-a-match)
- [Saving the match](#saving-the-match)
- [Offline use and sync](#offline-use-and-sync)
- [Live match](#live-match)
- [Leaderboard, My stats and the glance](#leaderboard-my-stats-and-the-glance)
- [Unlinking](#unlinking)
- [Troubleshooting](#troubleshooting)
- [Building the store package](#building-the-store-package)
- [Store checklist](#store-checklist)

## What you need

- A [supported watch](#supported-watches) paired with a phone that runs the **Garmin Connect** app. The watch reaches the internet only through that phone, over Bluetooth.
- A Padel Tracker account on the server (register at `https://<your-server>/register`).
- The server address, for example `https://padel.example.com`, from whoever runs it.
- Until the app is in the Connect IQ Store: a computer with the [Connect IQ SDK](https://developer.garmin.com/connect-iq/sdk/) to build the app and a USB cable for the watch (see [Installing the app](#installing-the-app)).

Scoring works without any of the server parts: you can install the app and keep score straight away. Linking, saving to your account and the stats need the server.

## The server must be on HTTPS

A real watch sends its requests through Garmin Connect on the phone, and Connect IQ only allows **HTTPS** addresses there, with a certificate the phone trusts (a public certificate authority such as Let's Encrypt; not a self-signed certificate). A plain `http://` address, a LAN address such as `http://192.168.1.10:3000` or a self-signed certificate fails on a watch: every screen that needs the server shows **No connection**.

So the Padel Tracker server has to be **deployed on an HTTPS address before anyone can link a watch**. Choosing the host is tracked in #18; the database side is in [DEPLOYMENT.md](DEPLOYMENT.md), including the reverse proxy setting that the pairing code limit needs.

Only the Connect IQ **simulator** can talk to `http://localhost:3000`, and only after you untick **Settings > Use Device HTTPS Requirements** in the simulator. That is for development; it does not help a real watch.

## Supported watches

The app is a Connect IQ **watch app** for these devices (Connect IQ API 4.0.0 or later). The names are those of Garmin's device files in Connect IQ SDK 9.3.0; one device id can cover several models.

| Device id | Watches | Screen |
|---|---|---|
| `fenix7s` | fēnix 7S | round, 240 x 240, MIP |
| `fenix7` | fēnix 7, quatix 7 | round, 260 x 260, MIP |
| `fenix7x` | fēnix 7X, tactix 7, quatix 7X Solar, Enduro 2 | round, 280 x 280, MIP |
| `epix2` | epix (Gen 2), quatix 7 Sapphire | round, 416 x 416, AMOLED |
| `fr255` | Forerunner 255 | round, 260 x 260, MIP |
| `fr265` | Forerunner 265 | round, 416 x 416, AMOLED |
| `fr955` | Forerunner 955 / Solar | round, 260 x 260, MIP |
| `fr965` | Forerunner 965 | round, 454 x 454, AMOLED |
| `venu2` | Venu 2 | round, 416 x 416, AMOLED |
| `venu3` | Venu 3 | round, 454 x 454, AMOLED |
| `venu441mm` | Venu 4 41 mm | round, 390 x 390, AMOLED |
| `venu445mm` | Venu 4 45 mm, D2 Air X15 | round, 454 x 454, AMOLED |
| `vivoactive5` | vívoactive 5 | round, 390 x 390, AMOLED |

Only the repository owner changes this list (see [INSTRUCTIONS.md](agents/INSTRUCTIONS.md#target-devices)); `garmin/manifest.xml` holds it.

The fēnix, epix and Forerunner models have five buttons (UP, DOWN, START, BACK, LIGHT). The Venu and vívoactive models have a touchscreen and two or three buttons; on those, you score by tapping the screen (see [Controls](#controls)).

## Installing the app

### From the Connect IQ Store (later)

The app is not in the store yet: publishing needs the owner's Garmin developer account (see the [Store checklist](#store-checklist)). Once it is there, install it like any other Connect IQ app: in the Garmin Connect app on the phone, open the **Connect IQ Store**, search for **Padel Tracker** and install it on your watch. Then [set the server URL](#setting-the-server-url) and [link the watch](#linking-the-watch-to-your-account).

### Sideloading (now)

Until then, build the app yourself and copy it onto the watch.

1. Install the Connect IQ SDK with the **SDK Manager** (sign in with a Garmin account), and in the SDK Manager download SDK 9.3.0 (or later) and the device file for your watch.
2. Create a developer key once and keep it outside the repository. Any key works for sideloading:

   ```sh
   mkdir -p ~/garmin
   openssl genrsa -out ~/garmin/developer_key.pem 4096
   openssl pkcs8 -topk8 -inform PEM -outform DER -nocrypt \
     -in ~/garmin/developer_key.pem -out ~/garmin/developer_key.der
   ```

3. In a checkout of this repository, build for your watch's device id from the [table above](#supported-watches), for example a Forerunner 965:

   ```sh
   cd garmin
   monkeyc -f monkey.jungle -d fr965 -r -o bin/PadelTracker.prg -y ~/garmin/developer_key.der
   ```

4. Connect the watch with its USB cable. It shows up as a drive (on a Mac, newer models need an MTP tool such as OpenMTP).
5. Copy `bin/PadelTracker.prg` into the `GARMIN/APPS/` folder on the watch, then eject and unplug it.
6. On the watch, open the apps list (START on button watches, or the apps screen on Venu and vívoactive). **Padel Tracker** is in the list. You can add it to your favourites or controls like any app.

To update, build again and copy the new `.prg` over the old one with the same name. The watch keeps the app's stored data (the link, a match in progress and unsent matches) for the same app, so an update normally does not lose them; still, sync waiting matches before updating.

To remove it, delete `GARMIN/APPS/PadelTracker.prg` over USB.

## Setting the server URL

The app never has a server built in. It reads one setting, **Server URL**, for example `https://padel.example.com` (a trailing `/` is ignored). Until it is set, Link watch, Leaderboard and My stats show **Set the server in Garmin Connect**. Scoring works without it.

- **Installed from the store (or as the owner's beta app):** in the Garmin Connect app on the phone, select your watch, then **Activities & Apps** (on some versions **Connect IQ Apps**), **Padel Tracker**, **Settings**, and fill in **Server URL**. Save; the watch receives it at the next sync with the phone.
- **Sideloaded:** Garmin Connect cannot edit the settings of a sideloaded app. Connect IQ developers use this workaround, which Garmin does not document and which we have not been able to test on a watch:
  1. Run the app in the simulator for the same device (`connectiq`, then `monkeydo bin/PadelTracker.prg fr965`).
  2. In the simulator, open **File > Edit Persistent Storage > Edit Application.Properties data**, enter the Server URL and send it to the simulator.
  3. The simulator writes a settings file ending in `.SET` in its temporary `GARMIN` folder (search your temp folder for `*.SET`).
  4. Rename it to the name of the `.prg` (`PADELTRACKER.SET` for `PadelTracker.prg`) and copy it to `GARMIN/APPS/SETTINGS/` on the watch.

  If the watch still says **Set the server in Garmin Connect**, the reliable route is the owner's beta app (see the [Store checklist](#store-checklist)): beta apps can be configured in Garmin Connect.
- **Simulator:** **File > Edit Persistent Storage > Edit Application.Properties data**. For a local server use `http://localhost:3000` and untick **Settings > Use Device HTTPS Requirements**.

## Linking the watch to your account

Linking gives the watch its own key to your account, so it can save matches and load your stats. You do it once per watch; the link lasts 180 days.

1. On the watch, open Padel Tracker and select **Link watch** (the fourth entry of the main menu).
2. The watch shows **Getting a code...**, then a six-character code such as `ABC-234` and, under it, **Open padel.example.com/link**.
3. On your phone or computer, open that address (`https://<your-server>/link`). Log in if asked; you come back to the page afterwards.
4. Type the code (capitals, spaces and the dash do not matter) and press **Link watch**. The page says **Your watch is linked**.
5. Within about five seconds the watch shows **Linked as <your username>**. Press START (or BACK) to return to the menu, where the entry now reads **Unlink**.

The code is valid for 10 minutes. If it runs out, the watch shows **Code expired. Press start to try again.**; START gets a new code. The watch keeps track of the 10 minutes itself, so it shows this at its next check after the time is up even when it cannot reach the server. BACK leaves the Link watch screen and cancels the attempt.

The watch asks the server every 5 seconds whether the code was approved. If the server says it is asking too often (for example when a slow phone link delivers two checks at once), the watch keeps waiting and asks 5 seconds less often for the rest of that attempt. If three of those checks in a row fail (no connection, or a server error), it stops and shows **No connection. Press start to try again.** or **Server error. Press start to try again.**

If too many codes were requested from your network (more than 10 in 10 minutes), the watch shows **Too many attempts, try again later** instead of a code. It does not try again by itself; wait, then press START.

## Scoring a match

### Starting

Select **New match**. The setup screen has:

| Entry | Values (select to switch) | Default |
|---|---|---|
| **Start** | starts the match (on a linked watch, opens **Players** until all three are chosen) | |
| **Players** | only on a linked watch: how many players are chosen, for example **2/3**; opens **Players** | 0/3 |
| **At 40-40** | **Golden point** (the next point wins the game) or **Advantage** | Golden point |
| **Sets** | **Best of 3** or **Best of 1** | Best of 3 |
| **First serve** | **Us** or **Them** | Us |

Scoring needs no phone, no server and no link.

Rules: points go 0, 15, 30, 40, game. A set is won at 6 games with a 2-game lead; at 6-6 a tie-break to 7 points with a 2-point lead decides it (the set counts 7-6). Service changes every game; in a tie-break it changes after the first point and then every two points.

### Choosing the players (linked watch)

On a linked watch you choose the players before the match. **Players** (or **Start** before all three are chosen) opens the same **Players** screen as at Save: pick the **Partner**, **Opponent 1** and **Opponent 2** (each shows **Choose** until picked) from **Choose player**. The player list kept on the watch works without a connection; **Guest 1** to **Guest 3** are always there. The last entry, **Start**, starts the match. Before all three are chosen it carries the hint **Players at Save**: the match starts with the players chosen so far and the others are asked at Save. BACK returns to the setup screen and keeps the players.

The players are stored with the match, so they survive **Leave** and closing the app. If the watch is unlinked or linked to another account before the match is saved, they are dropped (they came from that account's player list); the match itself is kept.

A watch that is not linked has no **Players** entry: it asks for the players at Save, as before.

### Live score

When the watch is linked, a server is set and all three players were chosen before the match, the watch also sends the score to the server while you play, so the other players see it under [Live match](#live-match) on their linked watches. It sends when the match screen opens (start or resume) and after every point and undo; nothing is sent in between, and scoring never waits for it. Without a connection the score just is not sent, and the next point sends the whole score again. Saving the match (**Save match**) and **Discard** end the live match on the server. Unlinked, without a server, or with players left for Save, nothing is sent. If the end call cannot reach the server (no connection at Save), the live match goes away once the saved match reaches the server, or after 30 minutes without an update.

### The score screen

The top half is **US** (your team) and the bottom half **THEM**. Each half shows the points in large type (0, 15, 30, 40, or **AD** for advantage; the points of the tie-break during a tie-break), and under it **Games 3  Sets 1** (or **Tie-break  Sets 1**). A dot marks the team that serves the next point.

### Controls

| What | Button watches (fēnix, epix, Forerunner) | Touch watches (Venu, vívoactive) |
|---|---|---|
| Point for Us | UP | Tap the top half |
| Point for Them | DOWN | Tap the bottom half |
| Undo the last point | BACK | BACK button |
| Match menu | START, or hold UP (MENU) | START button, or touch and hold the screen |

Swipes are ignored, so a swipe cannot score a point. Undo works back to the first point. The watch vibrates briefly for a point and longer for a game, set or match (unless vibration is turned off on the watch).

The **Match** menu has **Undo**, **End match** (stop now and keep the score), **Leave** ("Resume later": back to the main menu, the match is kept) and **Discard** (throw the match away). BACK closes the menu.

### The result screen

When a team wins the last set, or after **End match**, the screen shows **You won**, **They won** or **Match ended**, and the hint **START: save, BACK: undo**.

- **START** (or a tap) saves the match: see [Saving the match](#saving-the-match). For 1.5 seconds after the match ends the screen ignores it, so a quick double tap on the match point does not save by accident.
- **BACK** undoes the last point (or the End match) and returns to scoring.
- Hold UP or touch and hold opens the match menu (**Undo**, **Leave**, **Discard**).

After **End match** only finished sets count: ending at one set to nothing and 3-2 in the second set saves 1-0.

### Leaving and resuming

The match is stored on the watch after every point, so closing the app, a low battery warning or **Leave** does not lose it.

- When the app starts with a stored match, it asks **Unfinished match**: **Resume** or **Discard**. BACK goes to the main menu and keeps it.
- **New match** while a match is stored asks the same: **Resume** or **Discard, start new**. The old match is only replaced when you press **Start** on the setup screen, so backing out of setup still keeps it.

## Saving the match

**START** on the result screen opens **Players** (already filled with the players chosen before the match, if any; they can still be changed):

1. Pick the **Partner**, **Opponent 1** and **Opponent 2**. Each opens **Choose player**: the players you play with most, from the server (up to 20), then **Guest 1**, **Guest 2** and **Guest 3** for anyone not in the list. You are always the fourth player, as the linked account.
2. Select **Save match** (it shows **Choose 3 players first** until all three are picked).

BACK on the Players screen returns to the result screen; nothing is lost.

The watch then shows **Saving...** and one of:

| Message | What it means |
|---|---|
| **Saved** | The server recorded the match. It is on the website and in the leaderboard. |
| **Saved on watch, will sync** | No connection, a server error or no server set. The match waits on the watch and is sent later (see below). |
| **Saved on watch. Link the watch to sync.** | The watch is not linked. Link it; the match is sent afterwards. |
| **Not saved: <reason> Kept under Sync to fix or discard.** | The server refused the match, for example because the same person was picked twice. Fix it under **Sync** (see below). |
| **Sync queue full. Sync first.** | 25 matches are already waiting. The match stays on the watch; sync first, then save it. |
| **Matches of another account were not sent. Discard them under Sync.** | Some waiting matches were saved while another account was linked. They are never sent as your account; discard them under **Sync** (see below). |

START or BACK closes the message.

A guest is saved under its name: the server finds your account's own guest called "Guest 1" or creates one with that name. Every account has its own guests, so your "Guest 1" is never another user's "Guest 1", nor a registered account that happens to have that name. Rename or merge it on the website later if you want it to be a real person. The player list is kept on the watch, so you can pick players without a connection, as long as it was loaded once.

## Offline use and sync

You do not need a connection on court. A saved match waits in a queue on the watch (up to 25 matches) until it can be sent:

- each time the app starts (on the main menu), in the background;
  this stops as soon as you pick a menu entry, and anything it had not finished is sent the next time;
- from **Sync (n)** in the main menu, which appears while n matches are waiting. It lists them (`2-1 vs Bea, Cy`, marked **Waiting**, **Other account** or with the server's reason) with **Send now** on top.

Each match carries its own key, so sending it twice (for example after the answer got lost on the way back) records it only once.

Select a queued match to see its menu:

- **Change players**: only for a match the server refused. It opens the Players screen again; **Save match** sends it again.
- **Discard**: removes it from the watch for good. This is the only choice for a match marked **Other account**.

A match that is still **Waiting** cannot have its players changed, because it may already be recorded with its answer lost. Discard it and enter it on the website if it is wrong.

## Live match

While someone scores a match you play in, your watch can show its score, read only.

### Who sees it

- **The partner and the two opponents** chosen on the scoring watch, when they have a Padel Tracker account **and a linked watch**. A player picked as **Guest 1** to **Guest 3** (or any guest) never sees it, even if that person has an account: the live match only knows them by the guest name.
- **Not the scorer**: the scoring watch never shows its own match.
- The scoring watch sends the score only when it is linked, has a server set and all three players were chosen before the match (see [Live score](#live-score)). A match whose players are chosen at Save is never live.

### Where it appears

On your watch, **Live match** is the first entry of the main menu, with the scorer's name under it, above **New match**. The watch asks the server each time the main menu shows (when the app starts and each time you come back to the menu); it does not check while the menu stays open. The entry is there only while your watch is linked and a server is set. With several live matches it shows the most recently updated one.

### The live score screen

Selecting **Live match** opens the live score. It looks like the scoring screen: your team on top (**US**), the other team below (**THEM**), each with its points in large type, **Games 3  Sets 1** (or **Tie-break  Sets 1**) under them, and a dot next to the team that serves. Player names are not shown.

- **LIVE** at the top is red while the score is current and grey otherwise; **View only** at the bottom shows that this screen cannot score. UP, DOWN, START, taps and holds do nothing; only BACK does something: it returns to the main menu.
- **Loading live score...** shows until the first score arrives.
- The score refreshes about **every 10 seconds** while the screen is open, and stops when you leave it. The scoring watch sends a new score only after a point, an undo or **End match**, so between points nothing changes.
- Without a connection the last score stays, with **Not current, retrying...** at the bottom (**Connection lost. Retrying...** when no score has arrived yet), and the watch keeps trying.
- When a team wins the match, it shows the result in sets (for example `2-1`) with **Final score**, plus **You won** or **They won**, and stops refreshing.
- When the scorer stops the match early with **End match**, it shows the final score the same way: the sets as they stood with **Final score**, and stops refreshing. **You won** or **They won** shows only when one team has more sets; with the sets level (for example `1-1` or `0-0`) neither shows. If the scorer then undoes **End match** and plays on, a screen that already shows the final score keeps it; open **Live match** again to follow the match.
- When the server reports that the match is no longer live, the screen shows **Match ended. It is no longer live.** and stops refreshing.
- If the server no longer accepts your watch's link, the watch forgets it and returns to the main menu, which then reads **Link watch**.

### When it goes away

The live match ends, and **Live match** leaves the menu the next time it shows, when:

- the scorer saves the match (**Save match**; the saved match also ends it once it reaches the server),
- the scorer discards it (**Discard** in the match menu or at **Unfinished match**, or **Discard, start new** followed by **Start**), or
- the scoring watch has sent no update for **30 minutes** (for example a long break, or the scoring watch lost its connection). The next point scored after that makes it live again.

The entry also goes away while your watch has no connection or is unlinked.

## Leaderboard, My stats and the glance

- **Leaderboard** shows the top 10 (`1. Name · 12`, the last number being points). UP and DOWN (or swipes) scroll; your row is highlighted.
- **My stats** shows your rank (**No rank** before your first match), points, **Played n** and **W · D · L**.

Both load from the server and keep the last result on the watch. Without a connection they show it with its age, for example **Offline, 5 min old**; START tries again. While the watch is not linked they say **Not linked. Press start to link the watch.**

On watches with glances, the **Padel** glance shows your rank and points from the last time a stats screen loaded (a glance cannot go online itself). It says **Open the app to load stats** until then, and **Link watch in the app** while unlinked.

## Unlinking

Select **Unlink** in the main menu. The watch asks **Unlink this watch?**; only a yes unlinks, and no or BACK leaves the watch linked. On yes the watch forgets its key, your username, your user id, the cached stats and the player list; the entry changes back to **Link watch**.

- Matches still waiting under **Sync (n)** stay on the watch. Each belongs to the account that was linked when it was saved. If you link the same account again, they are sent as usual. If another account is linked, they are not sent: they show as **Other account** under **Sync (n)** and can only be discarded. A match saved while the watch was not linked goes to the first account that sends it.
- Matches queued by an older version of the app did not record their account. The first time the updated app starts, they are given to the account that is still linked then, because they were most likely saved while it was linked. If no account is linked at that start, they follow the rule above and go to the first account that sends them. To be safe, sync waiting matches before updating.
- **Unlink on the watch does not revoke the key on the server**: a watch cannot do that by itself. The key stops working when it expires after 180 days, or when you revoke it. There is no web page for that yet; with the API and your login (not the watch):

  ```sh
  BASE=https://<your-server>
  TOKEN=$(curl -s -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -d '{"email":"<your-email>","password":"<your-password>"}' | sed -E 's/.*"token":"([^"]+)".*/\1/')
  curl -s "$BASE/api/devices" -H "Authorization: Bearer $TOKEN"
  curl -s -X DELETE "$BASE/api/devices/<device-id>" -H "Authorization: Bearer $TOKEN"
  ```

  Do this for a lost watch. A revoked watch gets **Link watch** the next time it talks to the server.

## Troubleshooting

| What you see | Why | What to do |
|---|---|---|
| **Set the server in Garmin Connect** | No Server URL setting. | [Set the server URL](#setting-the-server-url). |
| **No connection** (anywhere) | The watch could not reach the server: phone not nearby, Bluetooth off, Garmin Connect closed on the phone, no internet on the phone, or the server is not on HTTPS with a valid certificate. | Open Garmin Connect on the phone and check the watch shows as connected. Open `https://<your-server>/api/me` in the phone's browser: it must load without a certificate warning. Then press START to try again. |
| **Server error** while linking | The server answered with an error. | Press START to try again. If it persists, ask whoever runs the server to check its log and the reverse proxy setting in [DEPLOYMENT.md](DEPLOYMENT.md#reverse-proxy). |
| **Too many attempts, try again later** while linking | More than 10 codes were requested from one network in 10 minutes. | Wait 10 minutes and press START. |
| **Code expired. Press start to try again.** | The code was not entered within 10 minutes, or was already used. | Press START for a new code and enter it promptly. |
| The `/link` page says **Unknown or expired code** or **This code has already been used** | Typo, or the code ran out or was used. | Check the code on the watch (codes never contain 0, O, 1 or I); press START on the watch for a new one if needed. |
| The `/link` page says **Too many attempts** | More than 10 tries from your account in 10 minutes. | Wait the time it shows. |
| **Link watch** opens by itself | The server refused the watch's key: it expired, was revoked, or the watch was linked before device records existed. A sync that asks the server who is linked and gets no user back counts as a refused key too. | Link the watch again. Waiting matches are kept and sent afterwards. |
| **Not saved: <reason>** | The server refused the match, for example **All four players must be different people** when a guest name matches a player already in the match. | **Sync (n)**, select the match, **Change players**, then **Save match**. Or **Discard** it and enter it on the website. |
| **Saved on watch, will sync** stays for days | The watch never reaches the server (see **No connection**). | Fix the connection, then **Sync (n) > Send now**. |
| **Sync queue full. Sync first.** | 25 matches are waiting. | **Sync (n) > Send now** when connected, or discard old ones. |
| The player list is empty (only guests) | It has never loaded: no link or no connection when the Players screen opened. | Link the watch, then open the Players screen once with a connection. |
| I do not see **Live match** | The main menu shows it only on a linked watch with a server set, and checks only when the menu shows. You do not see it when: your watch is not linked or has no connection; the scorer picked you as a guest (**Guest 1** to **Guest 3**) instead of from the player list; the scorer chose the players at Save instead of before the match; the scoring watch is not linked, has no server set or cannot reach the server; it is your own match (the scorer never sees it); or no point was scored for 30 minutes. | Link your watch and check its connection. Ask the scorer to pick you from the list under **Players** on the setup screen before **Start**. To check again, go back to the main menu: open any entry (for example **Leaderboard**) and press BACK, or restart the app. |
| The live score is behind | Your watch asks for the score about every 10 seconds, and the scoring watch sends it only after a point or an undo, through its phone. When the scorer's phone link drops, points are not sent until the next point after it comes back. **Not current, retrying...** means your own watch cannot reach the server. | Wait for the next point: it sends the whole score again. If it stays behind, the scorer checks that Garmin Connect is open on their phone and the watch shows as connected; for **Not current, retrying...** check your own phone. |
| **Match ended. It is no longer live.** while the match goes on | The scorer saved or discarded it, or no update came for 30 minutes, so the server dropped it. | Press BACK. When the scorer scores the next point, **Live match** comes back the next time the main menu shows. |
| Leaderboard shows **Offline, 3 h old** | Last loaded 3 hours ago; no connection now. | Press START when connected. |
| The app is missing on the watch after sideloading | The `.prg` was built for another device id, or not copied into `GARMIN/APPS/`. | Build with your watch's id from [Supported watches](#supported-watches) and copy it again. |
| The app shows **IQ!** and closes | It crashed. | The watch writes `GARMIN/APPS/LOGS/CIQ_LOG.YAML`; open an issue with that file's error lines (no personal data). |

## Building the store package

The store takes one `.iq` file with a release build for every device in `garmin/manifest.xml`, signed with the owner's **permanent developer key**. `garmin/ci/package.sh` builds it (`monkeyc -e -r -w -l 3`).

### With GitHub Actions

`.github/workflows/garmin-release.yml` (**Garmin release package**) runs only when started by hand. It needs the repository secret `CIQ_DEVELOPER_KEY_B64` (see the [checklist](#store-checklist)). It writes the key to the runner's temp folder, builds the package in the same pinned Connect IQ SDK image as CI, deletes the key and uploads `PadelTracker.iq` as the artifact `PadelTracker-iq-<commit>` (kept 30 days).

Run it from **Actions > Garmin release package > Run workflow**, choosing the branch or tag to build, or with `gh workflow run garmin-release.yml --ref <branch-or-tag>`. GitHub Actions must be enabled for the repository.

### On your own computer

With Docker, from the repository root, with the key outside the repository (here `~/garmin/developer_key.der`):

```sh
docker run --rm \
  -v "$PWD/garmin:/app" \
  -v "$HOME/garmin:/key:ro" \
  -w /app --entrypoint /bin/bash \
  ghcr.io/matco/connectiq-tester@sha256:802009faf9d65f4c321c059038272e027a79b120cf932abbb00856ae7cc4204f \
  ci/package.sh /key/developer_key.der
```

With the SDK installed instead, from `garmin/`: `ci/package.sh ~/garmin/developer_key.der`, or the same compiler call by hand:

```sh
monkeyc -f monkey.jungle -e -r -w -l 3 -o bin/PadelTracker.iq -y ~/garmin/developer_key.der
```

The package lands in `garmin/bin/PadelTracker.iq` (about 1 MB; `bin/` and `*.iq` are git-ignored, never commit them). The Visual Studio Code command **Monkey C: Export Project** does the same.

## Store checklist

Publishing needs the owner's Garmin developer account, so these steps are for the repository owner. Everything in the repository is ready up to the upload.

1. **Developer account.** Sign in at the [Garmin Connect IQ developer site](https://developer.garmin.com/connect-iq/) with a Garmin account and accept the Connect IQ developer agreement.
2. **Permanent developer key.** Generate one RSA 4096 key for the store and keep it for the life of the app: the store rejects an update signed with a different key, and a lost key means the app can never be updated (only republished as a new app).

   ```sh
   openssl genrsa -out developer_key.pem 4096
   openssl pkcs8 -topk8 -inform PEM -outform DER -nocrypt -in developer_key.pem -out developer_key.der
   ```

   Keep both files outside the repository, with a backup in a password manager or other private storage. Never commit them, paste them into an issue or attach them anywhere (`*.der` and `*.pem` are git-ignored as a safety net). The throwaway keys that CI generates are not usable for the store.
3. **GitHub secret** (only for the release workflow). Base64-encode the `.der` file and save it as the repository secret `CIQ_DEVELOPER_KEY_B64` (**Settings > Secrets and variables > Actions > New repository secret**):

   ```sh
   base64 -w0 developer_key.der        # Linux
   base64 -i developer_key.der         # macOS
   # or, without the value passing through the clipboard:
   base64 -w0 developer_key.der | gh secret set CIQ_DEVELOPER_KEY_B64 --repo <owner>/<repo>
   ```

4. **App id.** `garmin/manifest.xml` already has a random app id (`c20718af90ae4cfbb5f9cc1fdd06dab9`). It is not a secret; it identifies the app in the store, so keep it unchanged once the app is uploaded. For a **beta app** (to test the Server URL setting in Garmin Connect before release), Garmin asks for a separate app id: generate a new UUID without dashes, put it in the manifest for the beta build only (do not commit it), upload with **Beta App** ticked, and switch back to the production id for the release.
5. **Version.** `manifest.xml` holds no app version; the store records a version for each upload, set on the upload page. Use `major.minor.patch`, start with `1.0.0`, raise it for every upload, and tag the commit you built (for example `garmin-v1.0.0`) so the same package can be rebuilt. Every version keeps the same app id and the same key.
6. **Build the package** with the release workflow or the local command in [Building the store package](#building-the-store-package), from the tagged commit.
7. **Store listing.** Suggested text:

   - Name: **Padel Tracker**
   - Short description: "Score padel matches on your wrist and save them to your Padel Tracker leaderboard."
   - Description: "Keep the score of a doubles padel match with one button press per point: golden point or advantage, best of 1 or 3 sets, tie-breaks and service tracked for you, unlimited undo. Pick your partner and opponents before the match or at the end and the result goes to your Padel Tracker account, where it counts for the leaderboard. Players with a linked watch can follow the score of a match they play in, live and read only. No signal on court? Matches wait on the watch and are sent later. Leaderboard, your stats and a glance with your rank. Needs a Padel Tracker account on a server you or your club run: set its address in the app settings and link the watch with a code."
   - Type: watch app. Category: the closest one the form offers (for example sports or fitness).
8. **Screenshots per screen size.** All supported watches are round; take screenshots in the simulator (**File > Save Screenshot** or the camera button) for each resolution: 240 x 240 (`fenix7s`), 260 x 260 (`fenix7`), 280 x 280 (`fenix7x`), 390 x 390 (`vivoactive5`), 416 x 416 (`venu2`) and 454 x 454 (`fr965`). Suggested screens: the score screen during a game, the result screen, Players, the live score (**Live match**), Leaderboard and My stats. Use made-up player names, not real people's. Check the store's current size and count limits on the upload page.
9. **Privacy note** for the listing (adapt the server wording to how it is run):

   > Padel Tracker sends data only to the server address you enter in the app settings, never to the developer or third parties. To link the watch it sends a pairing request; after linking, every request carries the watch's account key. When you save a match it sends the match result: your user id, the user ids or names of the other three players and the sets each team won. While you score a match whose players you chose before it started, it also sends the match in progress to the server when the match screen opens and after every point and undo: a match key, the user ids or guest names of the other three players and the current score (points, games, sets, serving team, tie-break and finished); the server shows that score, with the players' names, to the other players in it who have a linked watch, and deletes it when the match is saved or discarded, or after 30 minutes without an update. It downloads your user id, your leaderboard position, your stats, a list of up to 20 player names and, for a live match you play in, the scorer's name, the four players' names and the current score. The watch stores the account key, your username and user id, unsent matches (each with the account it was saved under), the players chosen for the match being played, that player list and the last stats it loaded, and deletes the key, username, user id, player list, the players chosen for the current match and stats when you unlink. It does not use location, heart rate, sensors or any other activity data. The server keeps the matches and, per linked watch, when it was linked and last used.

   Garmin's [publishing guide](https://developer.garmin.com/connect-iq/core-topics/publishing-to-the-store/) also asks developers to check their GDPR obligations: the server operator holds the personal data (accounts and matches) and answers requests to see or delete it.
10. **Upload.** On the developer site, **Submit an App**, upload `PadelTracker.iq`, fill in the listing, screenshots and privacy note, and submit. Garmin reviews it, usually within 72 hours; while it waits you can install it yourself from the store to test.
11. **Before telling players:** the server is deployed on HTTPS (#18), the store version links, saves a match and loads the leaderboard on a real watch, and this guide's [Installing](#installing-the-app) section says the app is in the store.
