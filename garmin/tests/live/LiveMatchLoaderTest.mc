import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for LiveMatchLoader, the main menu's Live match request
// (#193). Each test puts the stored session (and the caches a 401 clears)
// back at the end.

(:test)
function liveMatchLoaderShowsTheNewestMatchWhenLinked(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}, {"id" => 4, "scorer" => "Cy"}]});
    var changes = new CallCounter();
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(LiveListKeys.PATH.equals(client.paths[0]));
    Test.assert("/api/watch/live".equals(client.paths[0]));
    Test.assertEqual(changes.calls, 1);
    Test.assert(!loader.isLoading());
    var entry = loader.entry();
    Test.assert(entry != null);
    Test.assertEqual((entry as LiveMatchEntry).id, 9);
    Test.assert((entry as LiveMatchEntry).scorer.equals("Bo"));
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderShowsNothingForAnEmptyList(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    client.respondWith(200, {"matches" => []});
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, null));
    Test.assert(loader.entry() != null);
    // Shown again after the match ended: the entry goes away.
    Test.assert(loader.start(client, null));
    Test.assert(loader.entry() == null);
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderSendsNothingWhenUnlinked(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, null));
    Test.assert(loader.entry() != null);
    // Unlink: the entry is gone at once, before any new request.
    TokenStore.clear();
    Test.assert(loader.entry() == null);
    var changes = new CallCounter();
    Test.assert(!loader.start(client, changes.method(:onCall)));
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(changes.calls, 0);
    // Linking again does not bring the old entry back.
    TokenStore.save("other-token", "bob");
    Test.assert(loader.entry() == null);
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderSendsNothingWithoutAServer(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, null));
    Test.assert(loader.entry() != null);
    // The server URL was removed: no client, and the entry goes away.
    Test.assert(!loader.start(null, null));
    Test.assert(!loader.isLoading());
    Test.assert(loader.entry() == null);
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderDropsTheEntryWhenTheRequestFails(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    client.respondWith(-104, null);
    client.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    client.respondWith(500, {"error" => "Internal server error"});
    client.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    client.respondWith(200, {"error" => "unexpected"});
    var changes = new CallCounter();
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assert(loader.entry() != null);
    // No connection.
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assert(loader.entry() == null);
    // Server error.
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assert(loader.entry() != null);
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assert(loader.entry() == null);
    // A body without a matches array.
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assert(loader.entry() == null);
    // The menu hears about every answer.
    Test.assertEqual(changes.calls, 6);
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderForgetsTheAccountOnA401(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    var match = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var client = new DeferredApiClient(null);
    var changes = new CallCounter();
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assert(loader.isLoading());
    client.onResponse(401, {"error" => "Unauthorized"});
    // The account is forgotten and the menu refreshed (it then shows Link
    // watch and no Live match).
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(changes.calls, 1);
    Test.assert(!loader.isLoading());
    Test.assert(loader.entry() == null);
    match.restore();
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderIgnoresAnAnswerAfterCancel(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var first = new FakeApiClient();
    first.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(first, null));
    var linkWatch = new CallCounter();
    var changes = new CallCounter();
    var client = new DeferredApiClient(linkWatch.method(:onCall));
    Test.assert(loader.start(client, changes.method(:onCall)));
    Test.assert(loader.isLoading());
    // An entry is selected before the answer arrives.
    loader.cancel();
    Test.assert(!loader.isLoading());
    client.onResponse(200, {"matches" => []});
    // The late answer changes nothing: the menu is not called back and the
    // entry shown so far stays until the menu shows again.
    Test.assertEqual(changes.calls, 0);
    Test.assertEqual((loader.entry() as LiveMatchEntry).id, 9);
    // Cancelling again does nothing.
    loader.cancel();
    Test.assertEqual(changes.calls, 0);
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderOpensNoScreenOnA401AfterCancel(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    var match = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var linkWatch = new CallCounter();
    var changes = new CallCounter();
    var client = new DeferredApiClient(linkWatch.method(:onCall));
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, changes.method(:onCall)));
    loader.cancel();
    client.onResponse(401, {"error" => "Unauthorized"});
    // Like the background sync: the account is still forgotten, but no
    // screen opens and the menu is not touched.
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(linkWatch.calls, 0);
    Test.assertEqual(changes.calls, 0);
    match.restore();
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderIgnoresAnAnswerForAnotherLink(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("old-token", "ana");
    var client = new DeferredApiClient(null);
    var changes = new CallCounter();
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, changes.method(:onCall)));
    // The watch is linked to another account before the answer arrives.
    TokenStore.save("new-token", "bob");
    client.onResponse(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    Test.assert(loader.entry() == null);
    Test.assertEqual(changes.calls, 1);
    session.restore();
    return true;
}

(:test)
function liveMatchLoaderStartCancelsTheRequestBefore(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var first = new DeferredApiClient(null);
    var changes = new CallCounter();
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(first, changes.method(:onCall)));
    // The menu shows again before the first answer.
    var second = new FakeApiClient();
    second.respondWith(200, {"matches" => [{"id" => 5, "scorer" => "Cy"}]});
    Test.assert(loader.start(second, changes.method(:onCall)));
    Test.assertEqual(changes.calls, 1);
    first.onResponse(200, {"matches" => []});
    Test.assertEqual(changes.calls, 1);
    Test.assertEqual((loader.entry() as LiveMatchEntry).id, 5);
    session.restore();
    return true;
}

(:test)
function menuLayoutMovesEntriesDownWhileLiveMatchShows(logger as Test.Logger) as Boolean {
    Test.assertEqual(MenuLayout.LIVE_INDEX, 0);
    Test.assertEqual(MenuLayout.accountIndex(false), 3);
    Test.assertEqual(MenuLayout.syncIndex(false), 4);
    Test.assertEqual(MenuLayout.accountIndex(true), 4);
    Test.assertEqual(MenuLayout.syncIndex(true), 5);
    Test.assertEqual(MenuLayout.size(false, false), 4);
    Test.assertEqual(MenuLayout.size(false, true), 5);
    Test.assertEqual(MenuLayout.size(true, false), 5);
    Test.assertEqual(MenuLayout.size(true, true), 6);
    return true;
}

(:test)
function liveMatchLoaderHidesTheEntryAfterRelinkingUntilTheNewAnswer(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    var match = new StoredMatch();
    TokenStore.save("token-a", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, {"matches" => [{"id" => 9, "scorer" => "Bo"}]});
    var loader = new LiveMatchLoader();
    Test.assert(loader.start(client, null));
    Test.assert(loader.entry() != null);
    // A 401 on another request (a stats screen) forgets account A...
    var other = new DeferredApiClient(null);
    other.get("/api/watch/summary", new ResultCounter().method(:onResult));
    other.onResponse(401, {"error" => "Unauthorized"});
    Test.assert(!TokenStore.isPaired());
    // ...and the watch is linked again, as B or as A with a new token.
    TokenStore.save("token-b", "bob");
    Test.assert(loader.entry() == null);
    TokenStore.save("token-a2", "ana");
    Test.assert(loader.entry() == null);
    // The menu shows: A's entry stays hidden while the new request is out.
    var deferred = new DeferredApiClient(null);
    Test.assert(loader.start(deferred, null));
    Test.assert(loader.entry() == null);
    deferred.onResponse(200, {"matches" => [{"id" => 11, "scorer" => "Cy"}]});
    Test.assertEqual((loader.entry() as LiveMatchEntry).id, 11);
    match.restore();
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function menuLayoutKeepsTheFocusedEntryWhenLiveMatchComesOrGoes(logger as Test.Logger) as Boolean {
    // Live match appears: New match (0) is now at 1, Sync (4) at 5.
    Test.assertEqual(MenuLayout.moveFocus(0, false, true), 1);
    Test.assertEqual(MenuLayout.moveFocus(MenuLayout.accountIndex(false), false, true), MenuLayout.accountIndex(true));
    Test.assertEqual(MenuLayout.moveFocus(MenuLayout.syncIndex(false), false, true), MenuLayout.syncIndex(true));
    // Live match goes away: every entry moves up by one.
    Test.assertEqual(MenuLayout.moveFocus(1, true, false), 0);
    Test.assertEqual(MenuLayout.moveFocus(MenuLayout.accountIndex(true), true, false), MenuLayout.accountIndex(false));
    // Live match had the focus: the first entry gets it.
    Test.assertEqual(MenuLayout.moveFocus(MenuLayout.LIVE_INDEX, true, false), 0);
    // No change: the focus stays.
    Test.assertEqual(MenuLayout.moveFocus(2, true, true), 2);
    Test.assertEqual(MenuLayout.moveFocus(2, false, false), 2);
    // Unknown focus counts as the first entry.
    Test.assertEqual(MenuLayout.moveFocus(-1, false, true), 1);
    Test.assertEqual(MenuLayout.moveFocus(-1, true, false), 0);
    return true;
}

(:test)
function menuLayoutKeepsTheFocusWithinTheMenu(logger as Test.Logger) as Boolean {
    // Sync (n) had the focus (4) and went away: the last entry gets it.
    Test.assertEqual(MenuLayout.clampFocus(MenuLayout.syncIndex(false), false, false), MenuLayout.accountIndex(false));
    // Then Live match appears: Link watch / Unlink, now the last entry.
    var focus = MenuLayout.clampFocus(MenuLayout.syncIndex(false), false, false);
    Test.assertEqual(MenuLayout.clampFocus(MenuLayout.moveFocus(focus, false, true), true, false), MenuLayout.accountIndex(true));
    Test.assertEqual(MenuLayout.size(true, false) - 1, MenuLayout.accountIndex(true));
    // Live match appears while the queue empties in the same refresh.
    Test.assertEqual(MenuLayout.clampFocus(MenuLayout.moveFocus(MenuLayout.syncIndex(false), false, true), true, false), MenuLayout.accountIndex(true));
    // Entries that exist keep the focus.
    Test.assertEqual(MenuLayout.clampFocus(MenuLayout.syncIndex(true), true, true), MenuLayout.syncIndex(true));
    Test.assertEqual(MenuLayout.clampFocus(2, false, false), 2);
    Test.assertEqual(MenuLayout.clampFocus(0, true, true), 0);
    // A negative focus counts as the first entry.
    Test.assertEqual(MenuLayout.clampFocus(-1, false, true), 0);
    return true;
}
