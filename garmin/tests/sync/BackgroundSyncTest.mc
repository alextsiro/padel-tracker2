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

(:test)
function backgroundSyncSelectingAnEntryCancelsTheRunBeforeOpening(logger as Test.Logger) as Boolean {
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
    var opener = new MenuOpenRecorder(background);
    Test.assert(background.start(client, changes.method(:onCall)));
    Test.assert(background.isRunning());
    var calls = changes.calls;
    // New match is selected while the POST is in flight; MainMenu.onHide()
    // is not called (#172).
    background.cancelThenOpen(opener.method(:onOpen), :newMatch);
    Test.assertEqual(opener.ids.size(), 1);
    Test.assert(opener.ids[0] == :newMatch);
    // The run had stopped before the screen opened.
    Test.assertEqual(opener.openedWhileRunning, 0);
    Test.assert(!background.isRunning());
    // A late 401 does not open Link watch over the match screen.
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(linkWatch.calls, 0);
    Test.assertEqual(changes.calls, calls);
    Test.assertEqual(MatchQueue.count(), 1);
    Test.assert(!(MatchQueue.find("k1") as QueuedMatch).isRefused());
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function backgroundSyncEveryMenuEntryCancelsTheRunFirst(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    data.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    var linkWatch = new CallCounter();
    var background = new BackgroundSync();
    var opener = new MenuOpenRecorder(background);
    // Every entry of the main menu (null stands for any other entry, which
    // opens the placeholder): each selection is made while a new run is
    // in flight, as after returning to the menu.
    var entries = [:newMatch, :account, :sync, :leaderboard, :myStats, null] as Array<Object or Null>;
    for (var i = 0; i < entries.size(); i++) {
        // The previous late 401 forgot the account: link it again.
        TokenStore.save("test-token", "ana");
        TokenStore.saveUserId(1);
        // A new client per run, as SyncScreens.syncInBackground() makes.
        var client = new DeferredApiClient(linkWatch.method(:onCall));
        Test.assert(background.start(client, null));
        Test.assert(background.isRunning());
        background.cancelThenOpen(opener.method(:onOpen), entries[i]);
        Test.assert(!background.isRunning());
        client.onResponse(401, {"error" => "Unauthorized"});
    }
    Test.assertEqual(opener.ids.size(), entries.size());
    for (var i = 0; i < entries.size(); i++) {
        Test.assert(opener.ids[i] == entries[i]);
    }
    Test.assertEqual(opener.openedWhileRunning, 0);
    // None of the late 401s opened Link watch.
    Test.assertEqual(linkWatch.calls, 0);
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function backgroundSyncCancellingTwiceIsHarmless(logger as Test.Logger) as Boolean {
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
    var opener = new MenuOpenRecorder(background);
    // Cancelling with no run does nothing.
    background.cancel();
    Test.assert(!background.isRunning());
    Test.assert(background.start(client, changes.method(:onCall)));
    var calls = changes.calls;
    // The selection cancels the run, then MainMenu.onHide() cancels again.
    background.cancelThenOpen(opener.method(:onOpen), :sync);
    background.cancel();
    Test.assert(!background.isRunning());
    Test.assertEqual(opener.ids.size(), 1);
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(linkWatch.calls, 0);
    Test.assertEqual(changes.calls, calls);
    Test.assertEqual(MatchQueue.count(), 1);
    // Returning to the menu starts a new run, which still works as before:
    // a 401 while the menu shows opens Link watch. The late 401 forgot the
    // account, so it is linked again first.
    // Like SyncScreens.syncInBackground(), the new run gets a new client
    // (the cancelled one has dropped its 401 handler).
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    var next = new DeferredApiClient(linkWatch.method(:onCall));
    Test.assert(background.start(next, changes.method(:onCall)));
    Test.assert(background.isRunning());
    next.onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(linkWatch.calls, 1);
    summary.restore();
    data.restore();
    session.restore();
    return true;
}
