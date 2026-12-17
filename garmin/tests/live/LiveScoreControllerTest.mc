import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for LiveScoreController, the requests and poll timer of
// the live score screen (#194). poll() is the timer callback; the tests
// call it directly. Each test cancels the controller (stopping its timer)
// and puts the stored session (and the caches a 401 clears) back.

(:test)
function liveScoreControllerAsksForTheMatchAndKeepsPolling(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, LiveScoreFixtures.body(1));
    var changes = new CallCounter();
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    controller.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assert("/api/watch/live/9".equals(client.paths[0]));
    Test.assert(controller.path().equals(client.paths[0]));
    Test.assertEqual(controller.flow.state, LiveScoreState.LIVE);
    Test.assert(controller.isPolling());
    Test.assert(!controller.isRequesting());
    Test.assert(changes.calls >= 1);
    // Every tick asks again.
    client.respondWith(200, LiveScoreFixtures.with("points", ["0", "15"]));
    controller.poll();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert((controller.flow.score as LiveScore).points[MatchTeam.US].equals("0"));
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerSendsOneRequestAtATime(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new DeferredApiClient(null);
    var controller = new LiveScoreController(client, 9, null);
    controller.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(controller.isRequesting());
    // A slow answer: the ticks meanwhile send nothing.
    controller.poll();
    controller.poll();
    Test.assertEqual(client.paths.size(), 1);
    client.onResponse(200, LiveScoreFixtures.body(1));
    Test.assert(!controller.isRequesting());
    Test.assertEqual(controller.flow.state, LiveScoreState.LIVE);
    controller.poll();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(controller.isRequesting());
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerRecoversAfterANetworkFailure(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, LiveScoreFixtures.body(2));
    client.respondWith(-104, null);
    client.respondWith(200, LiveScoreFixtures.body(2));
    var changes = new CallCounter();
    var controller = new LiveScoreController(client, 4, changes.method(:onCall));
    controller.start();
    Test.assertEqual(controller.flow.state, LiveScoreState.LIVE);
    var before = changes.calls;
    controller.poll();
    // Connection lost: the score stays, not current, and polling goes on.
    Test.assertEqual(controller.flow.state, LiveScoreState.OFFLINE);
    Test.assert((controller.flow.score as LiveScore).points[MatchTeam.US].equals("15"));
    Test.assert(controller.isPolling());
    Test.assertEqual(changes.calls, before + 1);
    controller.poll();
    Test.assertEqual(controller.flow.state, LiveScoreState.LIVE);
    Test.assertEqual(client.paths.size(), 3);
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerStopsOnAFinishedMatch(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, LiveScoreFixtures.body(1));
    client.respondWith(200, LiveScoreFixtures.finished(1));
    var changes = new CallCounter();
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    controller.start();
    controller.poll();
    Test.assertEqual(controller.flow.state, LiveScoreState.FINISHED);
    Test.assert(!controller.isPolling());
    // The final score is drawn, then nothing more is asked.
    var drawn = changes.calls;
    controller.poll();
    Test.assertEqual(client.paths.size(), 2);
    Test.assertEqual(changes.calls, drawn);
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerStopsWhenTheMatchHasEnded(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(404, {"error" => "Live match not found"});
    var controller = new LiveScoreController(client, 9, null);
    controller.start();
    Test.assertEqual(controller.flow.state, LiveScoreState.ENDED);
    Test.assert(!controller.isPolling());
    controller.poll();
    Test.assertEqual(client.paths.size(), 1);
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerReturnsToTheMenuOnA401(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    var match = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var backToMenu = new CallCounter();
    var changes = new CallCounter();
    var client = new DeferredApiClient(backToMenu.method(:onCall));
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    controller.start();
    var drawn = changes.calls;
    client.onResponse(401, {"error" => "Unauthorized"});
    // The ApiClient forgot the account and called the screen's handler
    // (which returns to the main menu); the controller stopped.
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(backToMenu.calls, 1);
    Test.assertEqual(controller.flow.state, LiveScoreState.UNPAIRED);
    Test.assert(controller.flow.score == null);
    Test.assert(!controller.isPolling());
    Test.assert(!controller.isRequesting());
    Test.assertEqual(changes.calls, drawn);
    controller.poll();
    Test.assertEqual(client.paths.size(), 1);
    controller.cancel();
    match.restore();
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerSendsNothingAfterClose(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    var match = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var backToMenu = new CallCounter();
    var changes = new CallCounter();
    var client = new DeferredApiClient(backToMenu.method(:onCall));
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    controller.start();
    Test.assert(controller.isRequesting());
    var drawn = changes.calls;
    // BACK while a request is in flight.
    controller.cancel();
    Test.assert(!controller.isPolling());
    Test.assert(!controller.isRequesting());
    Test.assertEqual(controller.flow.state, LiveScoreState.CLOSED);
    // The late answer reaches nothing, and a tick that was already due
    // sends nothing.
    client.onResponse(200, LiveScoreFixtures.body(1));
    controller.poll();
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(changes.calls, drawn);
    Test.assertEqual(controller.flow.state, LiveScoreState.CLOSED);
    // A late 401 still forgets the account but opens nothing.
    TokenStore.save("test-token", "ana");
    client.send("/api/watch/live/9");
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(backToMenu.calls, 0);
    // Closing again does nothing more.
    controller.cancel();
    Test.assertEqual(changes.calls, drawn);
    match.restore();
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerDropsAnAnswerForAnOlderLink(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("old-token", "ana");
    var client = new DeferredApiClient(null);
    var controller = new LiveScoreController(client, 9, null);
    controller.start();
    // The watch was linked again before the answer arrived.
    TokenStore.save("new-token", "bob");
    client.onResponse(200, LiveScoreFixtures.body(1));
    Test.assertEqual(controller.flow.state, LiveScoreState.LOADING);
    Test.assert(controller.flow.score == null);
    Test.assert(!controller.isRequesting());
    // The next tick asks with the new token.
    controller.poll();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert("new-token".equals(client.requests[1].sentToken));
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerIgnoresA401ForAnOlderLink(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("old-token", "ana");
    var backToMenu = new CallCounter();
    var client = new DeferredApiClient(backToMenu.method(:onCall));
    var controller = new LiveScoreController(client, 9, null);
    controller.start();
    TokenStore.save("new-token", "bob");
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assert("new-token".equals(TokenStore.token()));
    Test.assertEqual(backToMenu.calls, 0);
    Test.assertEqual(controller.flow.state, LiveScoreState.LOADING);
    Test.assert(controller.isPolling());
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerSendsNothingWhenUnlinkedOrWithoutAServer(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.clear();
    var client = new FakeApiClient();
    var changes = new CallCounter();
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    controller.start();
    Test.assertEqual(controller.flow.state, LiveScoreState.UNPAIRED);
    Test.assertEqual(client.paths.size(), 0);
    Test.assert(!controller.isPolling());
    Test.assertEqual(changes.calls, 1);
    controller.cancel();
    TokenStore.save("test-token", "ana");
    controller = new LiveScoreController(null, 9, null);
    controller.start();
    Test.assertEqual(controller.flow.state, LiveScoreState.NO_SERVER);
    Test.assert(!controller.isPolling());
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerResumesWithTheKeptScoreAfterAPause(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new DeferredApiClient(null);
    var changes = new CallCounter();
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    controller.start();
    client.onResponse(200, LiveScoreFixtures.body(1));
    controller.poll();
    Test.assert(controller.isRequesting());
    // Another screen covers this one while a request is in flight.
    controller.pause();
    Test.assert(!controller.isPolling());
    Test.assert(!controller.isRequesting());
    Test.assertEqual(controller.flow.state, LiveScoreState.LIVE);
    // The late answer is dropped and a due tick sends nothing.
    var drawn = changes.calls;
    client.onResponse(200, LiveScoreFixtures.with("points", ["0", "0"]));
    controller.poll();
    Test.assertEqual(client.paths.size(), 2);
    Test.assertEqual(changes.calls, drawn);
    // Shown again: the kept score is not current until a fresh one arrives.
    var next = new DeferredApiClient(null);
    Test.assert(controller.resume(next));
    Test.assertEqual(controller.flow.state, LiveScoreState.OFFLINE);
    Test.assert((controller.flow.score as LiveScore).points[MatchTeam.US].equals("40"));
    Test.assert(controller.isPolling());
    Test.assertEqual(next.paths.size(), 1);
    Test.assert("/api/watch/live/9".equals(next.paths[0]));
    Test.assertEqual(changes.calls, drawn + 1);
    next.onResponse(200, LiveScoreFixtures.with("points", ["15", "0"]));
    Test.assertEqual(controller.flow.state, LiveScoreState.LIVE);
    Test.assert((controller.flow.score as LiveScore).points[MatchTeam.US].equals("15"));
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerDoesNotAskAgainForAFinishedMatchAfterAPause(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, LiveScoreFixtures.finished(1));
    var controller = new LiveScoreController(client, 9, null);
    controller.start();
    Test.assertEqual(controller.flow.state, LiveScoreState.FINISHED);
    controller.pause();
    var next = new FakeApiClient();
    next.respondWith(404, {"error" => "Live match not found"});
    Test.assert(controller.resume(next));
    // The final score stays; no request, so no 404 turns it into "ended".
    Test.assertEqual(controller.flow.state, LiveScoreState.FINISHED);
    Test.assertEqual((controller.flow.score as LiveScore).sets[MatchTeam.US], 2);
    Test.assertEqual(next.paths.size(), 0);
    Test.assert(!controller.isPolling());
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerDoesNotAskAgainForAnEndedMatchAfterAPause(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(404, {"error" => "Live match not found"});
    var controller = new LiveScoreController(client, 9, null);
    controller.start();
    controller.pause();
    var next = new FakeApiClient();
    Test.assert(controller.resume(next));
    Test.assertEqual(controller.flow.state, LiveScoreState.ENDED);
    Test.assertEqual(next.paths.size(), 0);
    Test.assert(!controller.isPolling());
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerLeavesWhenUnlinkedWhileHidden(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    var match = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var backToMenu = new CallCounter();
    var client = new DeferredApiClient(backToMenu.method(:onCall));
    var changes = new CallCounter();
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    controller.start();
    controller.pause();
    // A 401 arrives while hidden: the account is forgotten, but no handler
    // runs and nothing is drawn.
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(backToMenu.calls, 0);
    var drawn = changes.calls;
    var next = new FakeApiClient();
    Test.assert(!controller.resume(next));
    Test.assertEqual(controller.flow.state, LiveScoreState.UNPAIRED);
    Test.assertEqual(next.paths.size(), 0);
    Test.assert(!controller.isPolling());
    Test.assertEqual(changes.calls, drawn);
    controller.cancel();
    // Linked again as someone else while hidden: also leaves.
    TokenStore.save("first-token", "ana");
    controller = new LiveScoreController(new FakeApiClient(), 9, null);
    controller.start();
    controller.pause();
    TokenStore.save("second-token", "bob");
    Test.assert(!controller.resume(new FakeApiClient()));
    Test.assertEqual(controller.flow.state, LiveScoreState.UNPAIRED);
    controller.cancel();
    match.restore();
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerShowsNoServerWhenTheServerWasClearedWhileHidden(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, LiveScoreFixtures.body(1));
    var changes = new CallCounter();
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    controller.start();
    Test.assertEqual(controller.flow.state, LiveScoreState.LIVE);
    controller.pause();
    var drawn = changes.calls;
    // The server URL was cleared while hidden: no client. The LIVE marker
    // must not stay while nothing asks (#210).
    Test.assert(controller.resume(null));
    Test.assertEqual(controller.flow.state, LiveScoreState.NO_SERVER);
    Test.assert(!controller.isPolling());
    Test.assert(!controller.isRequesting());
    Test.assertEqual(changes.calls, drawn + 1);
    Test.assertEqual(client.paths.size(), 1);
    // Hidden and shown again without a server: still no server.
    controller.pause();
    Test.assert(controller.resume(null));
    Test.assertEqual(controller.flow.state, LiveScoreState.NO_SERVER);
    Test.assert(!controller.isPolling());
    // The server URL is back: asks again, the kept score not current until
    // a fresh one arrives.
    controller.pause();
    var next = new DeferredApiClient(null);
    Test.assert(controller.resume(next));
    Test.assertEqual(controller.flow.state, LiveScoreState.OFFLINE);
    Test.assert((controller.flow.score as LiveScore).points[MatchTeam.US].equals("40"));
    Test.assert(controller.isPolling());
    Test.assertEqual(next.paths.size(), 1);
    next.onResponse(200, LiveScoreFixtures.body(1));
    Test.assertEqual(controller.flow.state, LiveScoreState.LIVE);
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerKeepsAFinishedMatchWhenTheServerWasClearedWhileHidden(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, LiveScoreFixtures.finished(1));
    var controller = new LiveScoreController(client, 9, null);
    controller.start();
    controller.pause();
    Test.assert(controller.resume(null));
    Test.assertEqual(controller.flow.state, LiveScoreState.FINISHED);
    Test.assert(!controller.isPolling());
    controller.cancel();
    session.restore();
    return true;
}

(:test)
function liveScoreControllerLeavesWhenUnlinkedWhileHiddenWithoutAServer(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    var match = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, LiveScoreFixtures.body(1));
    var controller = new LiveScoreController(client, 9, null);
    controller.start();
    controller.pause();
    Test.assert(controller.resume(null));
    controller.pause();
    // Unlinked while hidden with no server: the screen still leaves.
    Session.forget();
    Test.assert(!controller.resume(null));
    Test.assertEqual(controller.flow.state, LiveScoreState.UNPAIRED);
    controller.cancel();
    match.restore();
    summary.restore();
    data.restore();
    session.restore();
    return true;
}
