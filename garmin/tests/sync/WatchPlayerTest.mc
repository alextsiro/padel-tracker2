import Toybox.Lang;
import Toybox.Test;

(:test)
function watchPlayerReadsThePlayerList(logger as Test.Logger) as Boolean {
    var players = WatchPlayer.listFromData({
        "players" => [
            {"id" => 2, "name" => "Bea"},
            {"id" => "3", "name" => "Bad id"},
            {"name" => "No id"},
            {"id" => 4, "name" => ""},
            "not an object",
            {"id" => 5, "name" => "Cy"}
        ]
    });
    Test.assert(players != null);
    var list = players as Array<WatchPlayer>;
    Test.assertEqual(list.size(), 2);
    Test.assertEqual(list[0].id as Number, 2);
    Test.assert("Bea".equals(list[0].name));
    Test.assertEqual(list[1].id as Number, 5);
    return true;
}

(:test)
function watchPlayerRejectsABodyWithoutPlayers(logger as Test.Logger) as Boolean {
    Test.assert(WatchPlayer.listFromData(null) == null);
    Test.assert(WatchPlayer.listFromData({"players" => "x"}) == null);
    Test.assert(WatchPlayer.listFromData({} as Dictionary) == null);
    return true;
}

(:test)
function watchPlayerKeepsAtMostTwentyPlayers(logger as Test.Logger) as Boolean {
    var items = [] as Array<Dictionary>;
    for (var i = 1; i <= 25; i++) {
        items.add({"id" => i, "name" => "P" + i});
    }
    var list = WatchPlayer.listFromData({"players" => items}) as Array<WatchPlayer>;
    Test.assertEqual(list.size(), SyncKeys.MAX_PLAYERS);
    return true;
}

(:test)
function watchPlayerSendsAnIdOrAGuestName(logger as Test.Logger) as Boolean {
    var known = new WatchPlayer(7, "Bernadette Alexandr…").toSlot();
    Test.assert(known instanceof Dictionary);
    Test.assertEqual((known as Dictionary).get("userId") as Number, 7);
    Test.assert(!(known as Dictionary).hasKey("username"));
    var guest = new WatchPlayer(null, "Guest 2").toSlot();
    Test.assert(guest instanceof String);
    Test.assert("Guest 2".equals(guest as String));
    return true;
}

(:test)
function watchPlayerComparesById(logger as Test.Logger) as Boolean {
    var bea = new WatchPlayer(2, "Bea");
    Test.assert(bea.sameAs(new WatchPlayer(2, "Other name")));
    Test.assert(!bea.sameAs(new WatchPlayer(3, "Bea")));
    Test.assert(!bea.sameAs(new WatchPlayer(null, "Bea")));
    var guest = new WatchPlayer(null, "Guest 1");
    Test.assert(guest.sameAs(new WatchPlayer(null, "Guest 1")));
    Test.assert(!guest.sameAs(new WatchPlayer(null, "Guest 2")));
    // Round trip through storage.
    var copy = WatchPlayer.fromData(guest.toData()) as WatchPlayer;
    Test.assert(copy.isGuest());
    Test.assert(copy.sameAs(guest));
    return true;
}

(:test)
function syncFormatAddsGuestsAfterThePlayers(logger as Test.Logger) as Boolean {
    var players = [new WatchPlayer(2, "Bea")] as Array<WatchPlayer>;
    var list = SyncFormat.candidates(players, "Guest $1$");
    Test.assertEqual(list.size(), 1 + SyncKeys.GUESTS);
    Test.assert("Bea".equals(list[0].name));
    Test.assert(list[1].isGuest());
    Test.assert("Guest 1".equals(list[1].name));
    Test.assert("Guest 3".equals(list[3].name));
    // The cached list itself is not changed.
    Test.assertEqual(players.size(), 1);
    return true;
}

(:test)
function syncFormatLabelsAQueuedMatch(logger as Test.Logger) as Boolean {
    var entry = SyncFixtures.entry("k1");
    Test.assert("2-1 vs Cy, Guest 1".equals(SyncFormat.entryLabel(entry, "$1$ vs $2$", "?")));
    var empty = new QueuedMatch("k2", new Lineup(), 0, 1);
    Test.assert("0-1 vs ?, ?".equals(SyncFormat.entryLabel(empty, "$1$ vs $2$", "?")));
    return true;
}
