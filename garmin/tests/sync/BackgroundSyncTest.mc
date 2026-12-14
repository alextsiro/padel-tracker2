import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for BackgroundSync, the main menu's sync (#156).
// Storage is put back at the end of each test.

(:test)
function backgroundSyncIgnoresALate401AfterCancel(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    var linkWatch = new CallCounter();
    var changes = new CallCounter();
    var client = new DeferredApiClient(linkWatch.method(:onCall));
    var background = new BackgroundSync();
    Test.assert(background.start(client, changes.method(:onCall)));
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(background.isRunning());
    var calls = changes.calls;
    // A match screen opens over the menu while the POST is in flight.
    background.cancel();
    Test.assert(!background.isRunning());
    client.onResponse(401, {"error" => "Unauthorized"});
    // Link watch is not opened over the match and the menu is not touched.
    Test.assertEqual(linkWatch.calls, 0);
    Test.assertEqual(changes.calls, calls);
    // The match is kept, to be sent after linking again.
    Test.assertEqual(MatchQueue.count(), 1);
    Test.assert(!(MatchQueue.find("k1") as QueuedMatch).isRefused());
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function backgroundSyncOpensLinkWatchOnA401WhileTheMenuShows(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    var linkWatch = new CallCounter();
    var client = new DeferredApiClient(linkWatch.method(:onCall));
    var background = new BackgroundSync();
    Test.assert(background.start(client, null));
    // Not cancelled: the 401 still returns to Link watch.
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(linkWatch.calls, 1);
    Test.assertEqual(MatchQueue.count(), 1);
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function backgroundSyncRunsOnlyWhileMatchesWait(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    var client = new FakeMatchClient();
    var changes = new CallCounter();
    var background = new BackgroundSync();
    // An empty queue sends nothing.
    Test.assert(!background.start(client, changes.method(:onCall)));
    Test.assertEqual(client.paths.size(), 0);
    Test.assertEqual(changes.calls, 0);
    // A waiting match is sent; the menu hears when sending starts and ends,
    // and the finished run is let go.
    MatchQueue.put(SyncFixtures.entry("k1"));
    client.respondWith(201, {"message" => "Match recorded", "matchId" => 9});
    Test.assert(background.start(client, changes.method(:onCall)));
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(MatchQueue.count(), 0);
    Test.assertEqual(changes.calls, 2);
    Test.assert(!background.isRunning());
    // Cancelling after the end does nothing.
    background.cancel();
    Test.assertEqual(changes.calls, 2);
    data.restore();
    session.restore();
    return true;
}
