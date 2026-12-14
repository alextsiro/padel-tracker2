import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for MatchSync and PlayerListLoader
// (garmin/source/sync/). Each test links the simulator as "ana" (user id 1)
// and starts from an empty queue; both are put back at the end.

(:test)
function matchSyncSavesAQueuedMatch(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    var client = new FakeMatchClient();
    client.respondWith(201, {"message" => "Match recorded", "matchId" => 9});
    var counter = new CallCounter();
    var sync = new MatchSync(client, counter.method(:onCall));
    sync.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(SyncKeys.MATCHES_PATH.equals(client.paths[0]));
    Test.assert("k1".equals(client.keys[0] as String));
    // "Me" goes by the stored user id, never by name (#156).
    var mine = client.bodies[0].get("team1_player1") as Dictionary;
    Test.assertEqual(mine.get("userId") as Number, 1);
    Test.assert(!mine.hasKey("username"));
    Test.assertEqual(MatchQueue.count(), 0);
    Test.assertEqual(sync.state, SyncState.DONE);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_SAVED);
    // Redrawn when sending starts and when it is done.
    Test.assertEqual(counter.calls, 2);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncKeepsTheMatchWithoutConnection(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    MatchQueue.put(SyncFixtures.entry("k2"));
    var client = new FakeMatchClient();
    client.respondWith(-104, null);
    var sync = new MatchSync(client, null);
    sync.start();
    // Offline: the run stops after the first try and keeps both.
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(MatchQueue.count(), 2);
    Test.assertEqual(MatchQueue.pendingKeys().size(), 2);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_WAITING);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncRetriesWithTheSameKey(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    var client = new FakeMatchClient();
    // The first answer is lost (the server may have recorded it) ...
    client.respondWith(-2, null);
    // ... the retry finds the match already recorded under the key.
    client.respondWith(200, {"message" => "Match already recorded", "matchId" => 9});
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(MatchQueue.count(), 1);
    sync.start();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert("k1".equals(client.keys[0] as String));
    Test.assert("k1".equals(client.keys[1] as String));
    Test.assertEqual(MatchQueue.count(), 0);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_SAVED);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncKeepsARefusedMatchWithoutRetrying(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    MatchQueue.put(SyncFixtures.entry("k2"));
    var client = new FakeMatchClient();
    client.respondWith(400, {"error" => "All four players must be different people"});
    client.respondWith(201, {"message" => "Match recorded", "matchId" => 9});
    var sync = new MatchSync(client, null);
    sync.start();
    // k1 is refused and kept; k2 is still sent.
    Test.assertEqual(client.paths.size(), 2);
    Test.assertEqual(MatchQueue.count(), 1);
    var refused = MatchQueue.find("k1") as QueuedMatch;
    Test.assert(refused.isRefused());
    Test.assert("All four players must be different people".equals(refused.error as String));
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_REFUSED);
    Test.assert("All four players must be different people".equals(sync.lastError as String));
    // The next run does not send it again.
    sync.start();
    Test.assertEqual(client.paths.size(), 2);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_NOTHING);
    // After a correction it is sent again.
    refused.retry();
    MatchQueue.put(refused);
    client.respondWith(201, {"message" => "Match recorded", "matchId" => 10});
    sync.start();
    Test.assertEqual(client.paths.size(), 3);
    Test.assertEqual(MatchQueue.count(), 0);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncRetriesServerErrorsLater(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    var client = new FakeMatchClient();
    client.respondWith(500, {"error" => "Failed to record match"});
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assert(!(MatchQueue.find("k1") as QueuedMatch).isRefused());
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_WAITING);
    Test.assert(!MatchSync.isRefusal(429));
    Test.assert(!MatchSync.isRefusal(408));
    Test.assert(!MatchSync.isRefusal(401));
    Test.assert(MatchSync.isRefusal(400));
    Test.assert(MatchSync.isRefusal(413));
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncKeepsTheMatchOn401(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    var client = new FakeMatchClient();
    PlayerCache.save([new WatchPlayer(2, "Bea")] as Array<WatchPlayer>, "ana");
    client.respondWith(401, {"error" => "Unauthorized"});
    var counter = new CallCounter();
    var sync = new MatchSync(client, counter.method(:onCall));
    sync.start();
    Test.assert(!TokenStore.isPaired());
    // The cached player list of that account goes with the token.
    Test.assertEqual(PlayerCache.load("ana").size(), 0);
    Test.assertEqual(MatchQueue.count(), 1);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_UNLINKED);
    // Only the redraw for "sending": the view is dropped on a 401.
    Test.assertEqual(counter.calls, 1);
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncSendsNothingWhenUnlinkedOrWithoutServer(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.clear();
    MatchQueue.put(SyncFixtures.entry("k1"));
    var client = new FakeMatchClient();
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(client.paths.size(), 0);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_UNLINKED);
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    var noServer = new MatchSync(null, null);
    noServer.start();
    Test.assertEqual(noServer.outcome(), SyncState.OUTCOME_WAITING);
    Test.assertEqual(MatchQueue.count(), 1);
    // An empty queue has nothing to do.
    MatchQueue.remove("k1");
    var empty = new MatchSync(client, null);
    empty.start();
    Test.assertEqual(empty.state, SyncState.DONE);
    Test.assertEqual(empty.outcome(), SyncState.OUTCOME_NOTHING);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncRefusesAMatchWithAMissingPlayer(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(new QueuedMatch("k1", new Lineup(), 1, 0));
    var client = new FakeMatchClient();
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(client.paths.size(), 0);
    Test.assert((MatchQueue.find("k1") as QueuedMatch).isRefused());
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_REFUSED);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncStopsAfterCancel(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    MatchQueue.put(SyncFixtures.entry("k2"));
    // No answer yet: k1 stays in flight.
    var client = new FakeMatchClient();
    var counter = new CallCounter();
    var sync = new MatchSync(client, counter.method(:onCall));
    sync.start();
    Test.assertEqual(counter.calls, 1);
    sync.cancel();
    // The late answer is dropped by the client: k1 stays queued (it is sent
    // again later with the same key), k2 is not sent and the view is not
    // redrawn.
    client.onResponse(201, {"matchId" => 9});
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(MatchQueue.find("k1") != null);
    Test.assert(MatchQueue.find("k2") != null);
    Test.assertEqual(counter.calls, 1);
    // A later run sends both, k1 with its first key.
    client.respondWith(200, {"message" => "Match already recorded", "matchId" => 9});
    client.respondWith(201, {"message" => "Match recorded", "matchId" => 10});
    sync.start();
    Test.assert("k1".equals(client.keys[1] as String));
    Test.assertEqual(MatchQueue.count(), 0);
    data.restore();
    session.restore();
    return true;
}

(:test)
function playerListLoaderCachesTheList(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    var client = new FakeMatchClient();
    client.respondWith(200, {"players" => [{"id" => 2, "name" => "Bea"}]});
    Test.assert(new PlayerListLoader(client).start());
    Test.assert(SyncKeys.PLAYERS_PATH.equals(client.paths[0]));
    Test.assertEqual(PlayerCache.load("ana").size(), 1);
    // Offline the cache is kept.
    client.respondWith(-104, null);
    new PlayerListLoader(client).start();
    Test.assertEqual(PlayerCache.load("ana").size(), 1);
    // Unlinked or without a server nothing is asked.
    TokenStore.clear();
    Test.assert(!new PlayerListLoader(client).start());
    Test.assert(!new PlayerListLoader(null).start());
    // A cancelled request does not update the cache.
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    PlayerCache.clear();
    var loader = new PlayerListLoader(client);
    Test.assert(loader.start());
    loader.cancel();
    client.onResponse(200, {"players" => [{"id" => 2, "name" => "Bea"}]});
    Test.assertEqual(PlayerCache.load("ana").size(), 0);
    data.restore();
    session.restore();
    return true;
}
