import Toybox.Lang;
import Toybox.Test;

(:test)
function watchSummaryParsesTheResponse(logger as Test.Logger) as Boolean {
    var summary = WatchSummary.fromData(SummaryFixtures.body());
    Test.assert(summary != null);
    var parsed = summary as WatchSummary;
    Test.assertEqual(parsed.rank as Number, 3);
    Test.assertEqual(parsed.played, 5);
    Test.assertEqual(parsed.wins, 2);
    Test.assertEqual(parsed.draws, 1);
    Test.assertEqual(parsed.losses, 2);
    Test.assertEqual(parsed.points, 7);
    Test.assertEqual(parsed.top.size(), 3);
    Test.assertEqual(parsed.top[1].rank, 2);
    Test.assert("Carlos".equals(parsed.top[1].name));
    Test.assertEqual(parsed.top[1].points, 9);
    Test.assert(parsed.savedAt == null);
    return true;
}

(:test)
function watchSummaryParsesAnEmptyLeaderboard(logger as Test.Logger) as Boolean {
    var summary = WatchSummary.fromData(SummaryFixtures.empty()) as WatchSummary;
    Test.assert(summary.rank == null);
    Test.assertEqual(summary.played, 0);
    Test.assertEqual(summary.top.size(), 0);
    Test.assertEqual(summary.myIndex("ana"), -1);
    return true;
}

(:test)
function watchSummaryRejectsMalformedBodies(logger as Test.Logger) as Boolean {
    Test.assert(WatchSummary.fromData(null) == null);
    Test.assert(WatchSummary.fromData("text") == null);
    Test.assert(WatchSummary.fromData({"top" => []}) == null);
    Test.assert(WatchSummary.fromData({"me" => {}, "top" => []}) == null);
    Test.assert(WatchSummary.fromData({"me" => SummaryFixtures.empty().get("me"), "top" => "none"}) == null);
    var noPoints = {"rank" => 1, "played" => 1, "wins" => 1, "draws" => 0, "losses" => 0};
    Test.assert(WatchSummary.fromData({"me" => noPoints, "top" => []}) == null);
    return true;
}

(:test)
function watchSummarySkipsMalformedRowsAndKeepsTen(logger as Test.Logger) as Boolean {
    var rows = [null, {"rank" => "1", "name" => "x", "points" => 1}, {"rank" => 1, "name" => 5, "points" => 1}] as Array;
    for (var i = 0; i < 12; i++) {
        rows.add({"rank" => i + 1, "name" => "p" + i, "points" => 20 - i});
    }
    var summary = WatchSummary.fromData({"me" => SummaryFixtures.empty().get("me"), "top" => rows}) as WatchSummary;
    Test.assertEqual(summary.top.size(), 10);
    Test.assert("p0".equals(summary.top[0].name));
    Test.assert("p9".equals(summary.top[9].name));
    return true;
}

(:test)
function watchSummaryRoundTripsThroughToData(logger as Test.Logger) as Boolean {
    var copy = WatchSummary.fromData(SummaryFixtures.summary().toData()) as WatchSummary;
    Test.assertEqual(copy.rank as Number, 3);
    Test.assertEqual(copy.points, 7);
    Test.assertEqual(copy.losses, 2);
    Test.assertEqual(copy.top.size(), 3);
    Test.assert("ana".equals(copy.top[2].name));
    var empty = WatchSummary.fromData((WatchSummary.fromData(SummaryFixtures.empty()) as WatchSummary).toData()) as WatchSummary;
    Test.assert(empty.rank == null);
    Test.assertEqual(empty.top.size(), 0);
    return true;
}

(:test)
function watchSummaryFindsTheLinkedPlayer(logger as Test.Logger) as Boolean {
    var summary = SummaryFixtures.summary();
    Test.assertEqual(summary.myIndex("ana"), 2);
    // Matched through rank and points when the name differs (a rename).
    Test.assertEqual(summary.myIndex("someone else"), 2);
    Test.assertEqual(summary.myIndex(null), 2);
    // A shortened name.
    summary.rank = 1;
    summary.points = 12;
    Test.assertEqual(summary.myIndex("Bernadette Alexandra Smith"), 0);
    // No row with the player's rank and points.
    summary.rank = 4;
    Test.assertEqual(summary.myIndex("someone else"), -1);
    // Not ranked.
    summary.rank = null;
    Test.assertEqual(summary.myIndex("someone else"), -1);
    return true;
}

(:test)
function watchSummaryDoesNotGuessBetweenTiedRows(logger as Test.Logger) as Boolean {
    var summary = WatchSummary.fromData({
        "me" => {"rank" => 1, "played" => 1, "wins" => 1, "draws" => 0, "losses" => 0, "points" => 3},
        "top" => [
            {"rank" => 1, "name" => "x", "points" => 3},
            {"rank" => 1, "name" => "y", "points" => 3}
        ]
    }) as WatchSummary;
    Test.assertEqual(summary.myIndex("z"), -1);
    Test.assertEqual(summary.myIndex("y"), 1);
    return true;
}

(:test)
function watchSummaryDoesNotGuessATieAtTheEdgeOfTheList(logger as Test.Logger) as Boolean {
    // The player shares rank 10 with "j" but is the 11th row, not listed:
    // the one row with that rank and points may be someone else.
    var summary = SummaryFixtures.fullTop(10, 10, 5);
    Test.assertEqual(summary.top.size(), 10);
    Test.assertEqual(summary.myIndex("someone else"), -1);
    Test.assertEqual(summary.myIndex(null), -1);
    // The name still finds the row.
    Test.assertEqual(summary.myIndex("j"), 9);
    // The player's rank is below the list.
    summary = SummaryFixtures.fullTop(10, 11, 4);
    Test.assertEqual(summary.myIndex("someone else"), -1);
    return true;
}

(:test)
function watchSummaryFallsBackInsideAFullList(logger as Test.Logger) as Boolean {
    // Rank 9 is followed by rank 10, so the one rank-9 row is the player.
    var summary = SummaryFixtures.fullTop(10, 9, 22);
    Test.assertEqual(summary.myIndex("someone else"), 8);
    // A last row with a lower place than the player's rank (ties above it).
    summary = SummaryFixtures.fullTop(11, 9, 22);
    Test.assert(summary.rankFullyListed(9));
    Test.assert(!summary.rankFullyListed(11));
    return true;
}
