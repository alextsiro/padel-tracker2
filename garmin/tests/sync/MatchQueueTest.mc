import Toybox.Application;
import Toybox.Lang;
import Toybox.Test;

(:test)
function queuedMatchSurvivesStorage(logger as Test.Logger) as Boolean {
    var entry = SyncFixtures.entry("k1");
    var copy = QueuedMatch.fromData(entry.toData()) as QueuedMatch;
    Test.assert("k1".equals(copy.key));
    Test.assertEqual(copy.setsUs, 2);
    Test.assertEqual(copy.setsThem, 1);
    Test.assert(copy.lineup.isComplete());
    Test.assert(!copy.isRefused());

    entry.refuse("All four players must be different people");
    var refused = QueuedMatch.fromData(entry.toData()) as QueuedMatch;
    Test.assert(refused.isRefused());
    Test.assert("All four players must be different people".equals(refused.error as String));
    refused.retry();
    Test.assert(!refused.isRefused());
    Test.assert(refused.error == null);
    return true;
}

(:test)
function queuedMatchRejectsUnreadableData(logger as Test.Logger) as Boolean {
    Test.assert(QueuedMatch.fromData(null) == null);
    Test.assert(QueuedMatch.fromData({"key" => "", "us" => 1, "them" => 0}) == null);
    Test.assert(QueuedMatch.fromData({"key" => "k1", "us" => "1", "them" => 0}) == null);
    return true;
}

(:test)
function matchQueueAddsAndRemoves(logger as Test.Logger) as Boolean {
    var saved = new StoredSyncData();
    saved.clear();
    Test.assertEqual(MatchQueue.count(), 0);
    MatchQueue.put(SyncFixtures.entry("k1"));
    MatchQueue.put(SyncFixtures.entry("k2"));
    Test.assertEqual(MatchQueue.count(), 2);
    Test.assert("k1".equals(MatchQueue.all()[0].key));
    Test.assert(MatchQueue.find("k2") != null);
    MatchQueue.remove("k1");
    Test.assertEqual(MatchQueue.count(), 1);
    Test.assert(MatchQueue.find("k1") == null);
    // Removing a key that is not there changes nothing.
    MatchQueue.remove("k1");
    Test.assertEqual(MatchQueue.count(), 1);
    MatchQueue.remove("k2");
    Test.assertEqual(MatchQueue.count(), 0);
    Test.assert(Application.Storage.getValue(SyncKeys.QUEUE_KEY) == null);
    saved.restore();
    return true;
}

(:test)
function matchQueueNeverHoldsAMatchTwice(logger as Test.Logger) as Boolean {
    var saved = new StoredSyncData();
    saved.clear();
    MatchQueue.put(SyncFixtures.entry("k1"));
    var changed = new QueuedMatch("k1", SyncFixtures.lineup(), 0, 2);
    MatchQueue.put(changed);
    Test.assertEqual(MatchQueue.count(), 1);
    Test.assertEqual((MatchQueue.find("k1") as QueuedMatch).setsThem, 2);
    saved.restore();
    return true;
}

(:test)
function matchQueueSkipsRefusedMatchesWhenSending(logger as Test.Logger) as Boolean {
    var saved = new StoredSyncData();
    saved.clear();
    MatchQueue.put(SyncFixtures.entry("k1"));
    MatchQueue.put(SyncFixtures.entry("k2"));
    MatchQueue.refuse("k1", "Sets are required");
    var keys = MatchQueue.pendingKeys();
    Test.assertEqual(keys.size(), 1);
    Test.assert("k2".equals(keys[0]));
    // Refused matches still count for "Sync (n)".
    Test.assertEqual(MatchQueue.count(), 2);
    Test.assert((MatchQueue.find("k1") as QueuedMatch).isRefused());
    saved.restore();
    return true;
}

(:test)
function playerCacheKeepsTheListPerAccount(logger as Test.Logger) as Boolean {
    var saved = new StoredSyncData();
    saved.clear();
    Test.assertEqual(PlayerCache.load("ana").size(), 0);
    PlayerCache.save([new WatchPlayer(2, "Bea"), new WatchPlayer(3, "Cy")] as Array<WatchPlayer>, "ana");
    var players = PlayerCache.load("ana");
    Test.assertEqual(players.size(), 2);
    Test.assertEqual(players[1].id as Number, 3);
    Test.assertEqual(PlayerCache.load("bea").size(), 0);
    Test.assertEqual(PlayerCache.load(null).size(), 0);
    PlayerCache.clear();
    Test.assertEqual(PlayerCache.load("ana").size(), 0);
    saved.restore();
    return true;
}

(:test)
function matchQueueRefusesANewMatchWhenFull(logger as Test.Logger) as Boolean {
    var saved = new StoredSyncData();
    saved.clear();
    for (var i = 0; i < SyncKeys.MAX_QUEUE; i++) {
        Test.assert(MatchQueue.put(SyncFixtures.entry("k" + i)));
    }
    Test.assertEqual(MatchQueue.count(), 25);
    // A new match is refused and nothing changes ...
    Test.assert(!MatchQueue.put(SyncFixtures.entry("new")));
    Test.assertEqual(MatchQueue.count(), 25);
    Test.assert(MatchQueue.find("new") == null);
    // ... but a queued match can still be corrected ...
    var corrected = new QueuedMatch("k3", SyncFixtures.lineup(), 0, 2);
    Test.assert(MatchQueue.put(corrected));
    Test.assertEqual((MatchQueue.find("k3") as QueuedMatch).setsThem, 2);
    // ... and once one is sent there is room again.
    MatchQueue.remove("k0");
    Test.assert(MatchQueue.put(SyncFixtures.entry("new")));
    Test.assertEqual(MatchQueue.count(), 25);
    saved.restore();
    return true;
}
