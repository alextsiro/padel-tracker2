import Toybox.Lang;

// Text and lists for the player and Sync screens, built without WatchUi so
// they can be unit-tested. Templates come from resources/strings (the views
// load them).
module SyncFormat {

    // The players to pick from: `players`, then SyncKeys.GUESTS guests named
    // with `guestTemplate` ("Guest $1$" gives "Guest 1", "Guest 2", ...).
    function candidates(players as Array<WatchPlayer>, guestTemplate as String) as Array<WatchPlayer> {
        var list = players.slice(0, null);
        for (var i = 1; i <= SyncKeys.GUESTS; i++) {
            list.add(new WatchPlayer(null, Lang.format(guestTemplate, [i])));
        }
        return list;
    }

    // A queued match in the Sync list, from `template` ("$1$ vs $2$"): the
    // sets ("2-1") and the opponents ("Bea, Cy"; `missing` for an empty
    // position).
    function entryLabel(entry as QueuedMatch, template as String, missing as String) as String {
        var sets = ScoreFormat.pair(entry.setsUs, entry.setsThem);
        var opponents = nameOf(entry.lineup.get(SyncKeys.OPPONENT_1), missing) + ", "
            + nameOf(entry.lineup.get(SyncKeys.OPPONENT_2), missing);
        return Lang.format(template, [sets, opponents]);
    }

    function nameOf(player as WatchPlayer or Null, missing as String) as String {
        return player == null ? missing : player.name;
    }
}
