import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for LiveMatchEntry and LiveMatchList, the body of
// GET /api/watch/live (#193).

(:test)
function liveMatchListReadsAValidList(logger as Test.Logger) as Boolean {
    var list = LiveMatchList.fromData({"matches" => [{"id" => 12, "scorer" => "Ana"}]});
    Test.assert(list != null);
    Test.assert(!(list as LiveMatchList).isEmpty());
    var newest = (list as LiveMatchList).newest();
    Test.assert(newest != null);
    Test.assertEqual((newest as LiveMatchEntry).id, 12);
    Test.assert((newest as LiveMatchEntry).scorer.equals("Ana"));
    return true;
}

(:test)
function liveMatchListReadsAnEmptyList(logger as Test.Logger) as Boolean {
    var list = LiveMatchList.fromData({"matches" => []});
    Test.assert(list != null);
    Test.assert((list as LiveMatchList).isEmpty());
    Test.assert((list as LiveMatchList).newest() == null);
    return true;
}

(:test)
function liveMatchListIsNullWithoutAMatchesArray(logger as Test.Logger) as Boolean {
    Test.assert(LiveMatchList.fromData(null) == null);
    Test.assert(LiveMatchList.fromData("matches") == null);
    Test.assert(LiveMatchList.fromData({"error" => "Unauthorized"}) == null);
    Test.assert(LiveMatchList.fromData({"matches" => {"id" => 1, "scorer" => "Ana"}}) == null);
    Test.assert(LiveMatchList.fromData({"matches" => null}) == null);
    return true;
}

(:test)
function liveMatchListSkipsMalformedItems(logger as Test.Logger) as Boolean {
    var list = LiveMatchList.fromData({"matches" => [
        null,
        "Ana",
        {"id" => "7", "scorer" => "Ana"},
        {"id" => 0, "scorer" => "Ana"},
        {"id" => -3, "scorer" => "Ana"},
        {"id" => 1.5, "scorer" => "Ana"},
        {"scorer" => "Ana"},
        {"id" => 8},
        {"id" => 8, "scorer" => ""},
        {"id" => 8, "scorer" => 5}
    ]});
    Test.assert(list != null);
    Test.assert((list as LiveMatchList).isEmpty());
    Test.assert((list as LiveMatchList).newest() == null);
    return true;
}

(:test)
function liveMatchListUsesTheNewestOfSeveral(logger as Test.Logger) as Boolean {
    var list = LiveMatchList.fromData({"matches" => [
        {"id" => 30, "scorer" => "Cy"},
        {"id" => 20, "scorer" => "Bo"},
        {"id" => 10, "scorer" => "Ana"}
    ]});
    Test.assert(list != null);
    Test.assertEqual((list as LiveMatchList).matches.size(), 3);
    var newest = (list as LiveMatchList).newest() as LiveMatchEntry;
    Test.assertEqual(newest.id, 30);
    Test.assert(newest.scorer.equals("Cy"));
    Test.assertEqual((list as LiveMatchList).matches[2].id, 10);
    return true;
}

(:test)
function liveMatchListNewestIsTheFirstValidItem(logger as Test.Logger) as Boolean {
    // A malformed first item is skipped; the next valid one is the newest.
    var list = LiveMatchList.fromData({"matches" => [
        {"id" => "bad", "scorer" => "Cy"},
        {"id" => 20, "scorer" => "Bo"}
    ]});
    var newest = (list as LiveMatchList).newest() as LiveMatchEntry;
    Test.assertEqual(newest.id, 20);
    return true;
}

(:test)
function liveMatchListReadsAtMostThreeItems(logger as Test.Logger) as Boolean {
    var list = LiveMatchList.fromData({"matches" => [
        {"id" => 4, "scorer" => "Di"},
        {"id" => 3, "scorer" => "Cy"},
        {"id" => 2, "scorer" => "Bo"},
        {"id" => 1, "scorer" => "Ana"}
    ]});
    Test.assertEqual((list as LiveMatchList).matches.size(), LiveListKeys.MAX_MATCHES);
    Test.assertEqual(((list as LiveMatchList).newest() as LiveMatchEntry).id, 4);
    return true;
}
