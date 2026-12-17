import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for LivePublisher (garmin/source/live/LivePublisher.mc)
// and how MatchController uses it (#192).

// A match key in the MatchKey format.
(:debug)
function livePublisherKey() as String {
    return "w0123456789abcdef0123456789abcdef";
}

// The team wins `count` points in a row.
(:debug)
function livePublisherPoints(match as PadelMatch, team as Number, count as Number) as Void {
    for (var i = 0; i < count; i++) {
        match.pointWonBy(team);
    }
}

(:debug)
function livePublisherState(body as Dictionary) as Dictionary {
    return body["state"] as Dictionary;
}

// True when the state's points are `us` and `them`.
(:debug)
function livePublisherPointsAre(body as Dictionary, us as String, them as String) as Boolean {
    var points = livePublisherState(body)["points"] as Array<String>;
    return points.size() == 2 && us.equals(points[0]) && them.equals(points[1]);
}

// True when the state's `field` ("games" or "sets") is [us, them].
(:debug)
function livePublisherPairIs(body as Dictionary, field as String, us as Number, them as Number) as Boolean {
    var pair = livePublisherState(body)[field] as Array<Number>;
    return pair.size() == 2 && pair[0] == us && pair[1] == them;
}

(:test)
function livePublisherBodyOfANormalGame(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    livePublisherPoints(match, MatchTeam.US, 2);
    livePublisherPoints(match, MatchTeam.THEM, 1);
    var body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false);
    Test.assert(livePublisherKey().equals(body["key"] as String));
    var players = body["players"] as Dictionary;
    Test.assertEqual((players["partner"] as Dictionary)["userId"] as Number, 2);
    Test.assertEqual((players["opponent1"] as Dictionary)["userId"] as Number, 3);
    Test.assert("Guest 1".equals(players["opponent2"] as String));
    Test.assert(livePublisherPointsAre(body, "30", "15"));
    Test.assert(livePublisherPairIs(body, "games", 0, 0));
    Test.assert(livePublisherPairIs(body, "sets", 0, 0));
    var state = livePublisherState(body);
    Test.assertEqual(state["server"] as Number, 1);
    Test.assert(!(state["tieBreak"] as Boolean));
    Test.assert(!(state["finished"] as Boolean));

    // Us win the game: 1-0 in games, 0-0 in points, Them serve.
    livePublisherPoints(match, MatchTeam.US, 2);
    body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false);
    Test.assert(livePublisherPointsAre(body, "0", "0"));
    Test.assert(livePublisherPairIs(body, "games", 1, 0));
    Test.assertEqual(livePublisherState(body)["server"] as Number, 2);
    return true;
}

(:test)
function livePublisherBodyAtDeuceAndAdvantage(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    livePublisherPoints(match, MatchTeam.US, 3);
    livePublisherPoints(match, MatchTeam.THEM, 3);
    Test.assert(livePublisherPointsAre(LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false), "40", "40"));
    match.pointWonBy(MatchTeam.US);
    Test.assert(livePublisherPointsAre(LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false), "AD", "40"));
    match.pointWonBy(MatchTeam.THEM);
    Test.assert(livePublisherPointsAre(LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false), "40", "40"));
    match.pointWonBy(MatchTeam.THEM);
    var body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false);
    Test.assert(livePublisherPointsAre(body, "40", "AD"));
    Test.assert(livePublisherPairIs(body, "games", 0, 0));
    return true;
}

(:test)
function livePublisherBodyAtGoldenPoint(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, true, 1);
    livePublisherPoints(match, MatchTeam.US, 3);
    livePublisherPoints(match, MatchTeam.THEM, 3);
    var body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false);
    // No advantage at golden point; Them serve first.
    Test.assert(livePublisherPointsAre(body, "40", "40"));
    Test.assertEqual(livePublisherState(body)["server"] as Number, 2);
    // The deciding point wins the game.
    match.pointWonBy(MatchTeam.THEM);
    body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false);
    Test.assert(livePublisherPointsAre(body, "0", "0"));
    Test.assert(livePublisherPairIs(body, "games", 0, 1));
    Test.assertEqual(livePublisherState(body)["server"] as Number, 1);
    return true;
}

(:test)
function livePublisherBodyInATieBreak(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, true, 0);
    for (var i = 0; i < 6; i++) {
        livePublisherPoints(match, MatchTeam.US, 4);
        livePublisherPoints(match, MatchTeam.THEM, 4);
    }
    livePublisherPoints(match, MatchTeam.US, 3);
    livePublisherPoints(match, MatchTeam.THEM, 2);
    var body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false);
    Test.assert(livePublisherState(body)["tieBreak"] as Boolean);
    Test.assert(livePublisherPointsAre(body, "3", "2"));
    Test.assert(livePublisherPairIs(body, "games", 6, 6));
    // Us served the first tie-break point; after five points Them serve.
    Test.assertEqual(livePublisherState(body)["server"] as Number, 2);
    return true;
}

(:test)
function livePublisherBodyOfAFinishedMatch(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(1, true, 0);
    livePublisherPoints(match, MatchTeam.US, 24);
    var body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false);
    var state = livePublisherState(body);
    Test.assert(state["finished"] as Boolean);
    Test.assert(!(state["tieBreak"] as Boolean));
    Test.assert(livePublisherPairIs(body, "sets", 1, 0));
    Test.assert(livePublisherPointsAre(body, "0", "0"));
    return true;
}

(:test)
function livePublisherSendsTheStateWhenOpened(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    // Nothing is sent before the match screen opens.
    Test.assert(!publisher.publish(match, false));
    Test.assertEqual(client.paths.size(), 0);
    Test.assert(publisher.open(match, false));
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(LivePublishPaths.LIVE_PATH.equals(client.paths[0]));
    Test.assert(livePublisherKey().equals(client.bodies[0]["key"] as String));
    Test.assert(livePublisherPointsAre(client.bodies[0], "0", "0"));
    Test.assert(publisher.isInFlight());
    stored.restore();
    session.restore();
    return true;
}

// While a request is in flight only the latest state is kept, and it is sent
// when the answer arrives.
(:test)
function livePublisherCoalescesWhileARequestIsInFlight(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    publisher.open(match, false);
    match.pointWonBy(MatchTeam.US);
    Test.assert(publisher.publish(match, false));
    match.pointWonBy(MatchTeam.US);
    Test.assert(publisher.publish(match, false));
    Test.assertEqual(client.paths.size(), 1);

    client.onResponse(200, {"id" => 4});
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(livePublisherPointsAre(client.bodies[1], "30", "0"));
    // Nothing waits any more.
    client.onResponse(200, {"id" => 4});
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(!publisher.isInFlight());
    stored.restore();
    session.restore();
    return true;
}

(:test)
function livePublisherSendsNothingWhenUnlinked(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    TokenStore.clear();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    Test.assert(!publisher.open(new PadelMatch(3, true, 0), false));
    Test.assert(!publisher.canSend());
    publisher.end();
    Test.assertEqual(client.paths.size(), 0);
    stored.restore();
    session.restore();
    return true;
}

(:test)
function livePublisherSendsNothingWithoutAServer(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var publisher = new LivePublisher(null, livePublisherKey());
    Test.assert(!publisher.open(new PadelMatch(3, true, 0), false));
    Test.assert(!publisher.canSend());
    publisher.end();
    stored.restore();
    session.restore();
    return true;
}

(:test)
function livePublisherSendsNothingWithAnIncompleteLineup(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var partial = new Lineup();
    partial.choose(SyncKeys.PARTNER, new WatchPlayer(2, "Bea"));
    MatchStore.saveLineup(partial);
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    Test.assert(!publisher.open(match, false));
    // No players chosen at all.
    MatchStore.clearLineup();
    Test.assert(!publisher.publish(match, false));
    publisher.end();
    Test.assertEqual(client.paths.size(), 0);
    stored.restore();
    session.restore();
    return true;
}

// A lineup chosen under another account is dropped (MatchStore.lineup()).
(:test)
function livePublisherSendsNothingAfterAnAccountChange(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    TokenStore.save("other-token", "bo");
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    Test.assert(!publisher.open(new PadelMatch(3, true, 0), false));
    Test.assertEqual(client.paths.size(), 0);
    stored.restore();
    session.restore();
    return true;
}

// A failure is dropped; the next change sends the whole state again.
(:test)
function livePublisherDropsAFailureAndSendsTheNextChange(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    publisher.open(match, false);
    client.onResponse(-104, null);
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(!publisher.isInFlight());
    match.pointWonBy(MatchTeam.THEM);
    match.pointWonBy(MatchTeam.THEM);
    Test.assert(publisher.publish(match, false));
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(livePublisherPointsAre(client.bodies[1], "0", "30"));
    client.onResponse(500, null);
    Test.assert(publisher.canSend());
    Test.assertEqual(match.pointCount(), 2);
    stored.restore();
    session.restore();
    return true;
}

// A 401 forgets the account (Session.forget()) without a screen, and the
// match being scored stays as it is and stored; nothing more is sent.
(:test)
function livePublisherA401KeepsTheMatch(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    controller.pointFor(MatchTeam.US, 0);
    controller.pointFor(MatchTeam.US, 0);
    Test.assertEqual(client.paths.size(), 1);
    client.onResponse(401, null);
    Test.assert(!TokenStore.isPaired());
    // The waiting state is not sent without an account.
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(controller.match.pointCount(), 2);
    Test.assertEqual((MatchStore.load() as PadelMatch).pointCount(), 2);
    Test.assert(controller.key.equals(MatchStore.key()));
    Test.assertEqual(controller.pointFor(MatchTeam.THEM, 0), MatchEvent.POINT);
    Test.assertEqual(client.paths.size(), 1);
    stored.restore();
    session.restore();
    return true;
}

// A 401 for a token replaced since (the watch was linked again) leaves the
// new link alone (#167, #170) and publishing goes on.
(:test)
function livePublisherA401ForAnOldTokenKeepsTheNewLink(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    publisher.open(match, false);
    TokenStore.save("new-token", "ana");
    TokenStore.saveUserId(7);
    match.pointWonBy(MatchTeam.US);
    publisher.publish(match, false);
    client.onResponse(401, null);
    Test.assert("new-token".equals(TokenStore.token()));
    Test.assertEqual(client.paths.size(), 2);
    stored.restore();
    session.restore();
    return true;
}

// 409: the key is already saved as a match; publishing stops.
(:test)
function livePublisherStopsOnAlreadySaved(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    publisher.open(match, false);
    match.pointWonBy(MatchTeam.US);
    publisher.publish(match, false);
    client.onResponse(409, {"error" => "Match already saved"});
    Test.assert(publisher.isStopped());
    Test.assertEqual(client.paths.size(), 1);
    match.pointWonBy(MatchTeam.US);
    Test.assert(!publisher.publish(match, false));
    publisher.end();
    Test.assertEqual(client.paths.size(), 1);
    stored.restore();
    session.restore();
    return true;
}

(:test)
function livePublisherEndIsSentOnceAndLast(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new FakeApiClient();
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    client.respondWith(200, {"id" => 1});
    publisher.open(match, false);
    publisher.end();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[1]));
    Test.assert(livePublisherKey().equals((client.lastBody as Dictionary)["key"] as String));
    Test.assertEqual((client.lastBody as Dictionary).size(), 1);
    publisher.end();
    match.pointWonBy(MatchTeam.US);
    Test.assert(!publisher.publish(match, false));
    Test.assert(!publisher.open(match, false));
    Test.assertEqual(client.paths.size(), 2);
    stored.restore();
    session.restore();
    return true;
}

// End while a publish is in flight waits for its answer, so the late publish
// cannot bring the live match back after the end; the waiting state is not
// sent.
(:test)
function livePublisherEndWaitsForTheRequestInFlight(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    publisher.open(match, false);
    match.pointWonBy(MatchTeam.US);
    publisher.publish(match, false);
    publisher.end();
    // Discard clears the stored match (and its lineup) right after end().
    MatchStore.clear();
    // Closing the screen (Discard pops it) keeps the end waiting.
    publisher.close();
    Test.assertEqual(client.paths.size(), 1);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[1]));
    client.onResponse(200, {"ok" => true});
    Test.assertEqual(client.paths.size(), 2);
    stored.restore();
    session.restore();
    return true;
}

// A 401 for the publish the end waits for: the account is forgotten and no
// end follows.
(:test)
function livePublisherEndWaitingIsDroppedOnA401(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    publisher.open(new PadelMatch(3, true, 0), false);
    publisher.end();
    MatchStore.clear();
    client.onResponse(401, null);
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(client.paths.size(), 1);
    stored.restore();
    session.restore();
    return true;
}

// The watch is linked to another account while the end waits for the
// publish in flight (#215): the end call is not sent under the new token,
// the same rule as the kept final state of End match.
(:test)
function livePublisherEndWaitingIsDroppedForAnotherAccount(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    publisher.open(new PadelMatch(3, true, 0), false);
    publisher.end();
    MatchStore.clear();
    publisher.close();
    TokenStore.save("other-token", "bo");
    client.onResponse(200, {"id" => 1});
    Test.assert(TokenStore.isPaired());
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(!publisher.isInFlight());
    stored.restore();
    session.restore();
    return true;
}

// The match screen closes (Leave, or Save opening Players): what waited is
// dropped, the answer in flight sends nothing, and nothing is sent until it
// opens again.
(:test)
function livePublisherSendsNothingAfterClose(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    publisher.open(match, false);
    match.pointWonBy(MatchTeam.US);
    publisher.publish(match, false);
    publisher.close();
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 1);
    match.pointWonBy(MatchTeam.US);
    Test.assert(!publisher.publish(match, false));
    Test.assertEqual(client.paths.size(), 1);
    // Back from Players: the match screen opens again and publishes.
    Test.assert(publisher.open(match, false));
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(livePublisherPointsAre(client.bodies[1], "30", "0"));
    stored.restore();
    session.restore();
    return true;
}

// The controller publishes after every point and undo.
(:test)
function livePublisherControllerPublishesPointsAndUndo(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new FakeApiClient();
    controller.live = new LivePublisher(client, controller.key);
    client.respondWith(200, {"id" => 1});
    controller.screenOpened();
    client.respondWith(200, {"id" => 1});
    controller.pointFor(MatchTeam.US, 0);
    Test.assert(livePublisherPointsAre(client.lastBody as Dictionary, "15", "0"));
    client.respondWith(200, {"id" => 1});
    Test.assert(controller.undo());
    Test.assert(livePublisherPointsAre(client.lastBody as Dictionary, "0", "0"));
    // Nothing to undo: nothing sent.
    Test.assert(!controller.undo());
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(controller.key.equals((client.lastBody as Dictionary)["key"] as String));
    stored.restore();
    session.restore();
    return true;
}

(:test)
function livePublisherControllerEndsOnDiscard(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new FakeApiClient();
    controller.live = new LivePublisher(client, controller.key);
    client.respondWith(200, {"id" => 1});
    controller.screenOpened();
    controller.discard();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[1]));
    Test.assert(controller.key.equals((client.lastBody as Dictionary)["key"] as String));
    Test.assert(!MatchStore.hasMatch());
    stored.restore();
    session.restore();
    return true;
}

// Discard from the resume prompt: the screen never opened, the end is sent.
(:test)
function livePublisherControllerEndsOnDiscardWhenResumed(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var started = matchControllerNew(3);
    LiveFixtures.link();
    var controller = MatchController.resume() as MatchController;
    var client = new FakeApiClient();
    controller.live = new LivePublisher(client, controller.key);
    controller.discard();
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[0]));
    Test.assert(started.key.equals((client.lastBody as Dictionary)["key"] as String));
    stored.restore();
    session.restore();
    return true;
}

// Save: the last publish (the finished match) may still be on its way when
// Save opens Players and Save match ends the live match; the end waits for
// its answer, so the late publish cannot bring the live match back (#207).
(:test)
function livePublisherControllerEndsOnSave(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(1);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    matchControllerPoints(controller, MatchTeam.US, 24);
    Test.assert(controller.isOver());
    // The first point went out; the rest waited behind it.
    Test.assertEqual(client.paths.size(), 2);
    client.onResponse(200, {"id" => 1});
    // The finished match is published and still in flight.
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(livePublisherState(client.bodies[2])["finished"] as Boolean);
    // Save opens Players (the screen closes), then Save match ends it.
    controller.screenClosed();
    var queued = controller.toQueued();
    Test.assertEqual(queued.lineup.count(), 3);
    controller.finish();
    Test.assert(!MatchStore.hasMatch());
    Test.assertEqual(client.paths.size(), 3);
    // The end goes out only once the publish has been answered.
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 4);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[3]));
    Test.assert(queued.key.equals(client.bodies[3]["key"] as String));
    client.onResponse(200, {"ok" => true});
    Test.assertEqual(client.paths.size(), 4);
    stored.restore();
    session.restore();
    return true;
}

// Save with nothing in flight: the end is sent at once.
(:test)
function livePublisherControllerEndsOnSaveAtOnce(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(1);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.screenClosed();
    controller.finish();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[1]));
    stored.restore();
    session.restore();
    return true;
}

// Closed with a publish in flight and opened again (back from Players): the
// new publish waits for the old one, so one request at a time.
(:test)
function livePublisherReopenWaitsForTheRequestInFlight(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    publisher.open(match, false);
    publisher.close();
    Test.assert(publisher.isInFlight());
    match.pointWonBy(MatchTeam.THEM);
    Test.assert(publisher.open(match, false));
    Test.assertEqual(client.paths.size(), 1);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(livePublisherPointsAre(client.bodies[1], "0", "15"));
    stored.restore();
    session.restore();
    return true;
}

// Leave closes the publisher: no request follows.
(:test)
function livePublisherControllerLeaveStopsPublishing(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    controller.pointFor(MatchTeam.US, 0);
    controller.leave();
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(MatchStore.hasMatch());
    stored.restore();
    session.restore();
    return true;
}

// "Discard, start new" then Start ends the replaced match's live match.
(:test)
function livePublisherEndsTheReplacedStoredMatch(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var old = matchControllerNew(3);
    LiveFixtures.link();
    var client = new FakeApiClient();
    MatchController.endStoredLiveMatch(client);
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[0]));
    Test.assert(old.key.equals((client.lastBody as Dictionary)["key"] as String));
    // Without a stored match nothing is sent.
    MatchStore.clear();
    var none = new FakeApiClient();
    MatchController.endStoredLiveMatch(none);
    Test.assertEqual(none.paths.size(), 0);
    stored.restore();
    session.restore();
    return true;
}

// A match stopped with End match is sent as finished with the score as it
// stood, even with level sets (#212); in play it is not.
(:test)
function livePublisherBodyOfAMatchEndedEarly(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, true, 0);
    livePublisherPoints(match, MatchTeam.US, 4);
    livePublisherPoints(match, MatchTeam.THEM, 2);
    var body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, true);
    Test.assert(livePublisherState(body)["finished"] as Boolean);
    Test.assert(livePublisherPairIs(body, "games", 1, 0));
    Test.assert(livePublisherPairIs(body, "sets", 0, 0));
    Test.assert(livePublisherPointsAre(body, "0", "30"));
    body = LivePublisher.body(livePublisherKey(), SyncFixtures.lineup(), match, false);
    Test.assert(!(livePublisherState(body)["finished"] as Boolean));
    return true;
}

// The number of bodies sent to the live path with `finished` true.
// `paths` and `bodies` are those of a DeferredApiClient (a test-only class,
// so not named here).
(:debug)
function livePublisherFinishedCount(paths as Array<String>, bodies as Array<Dictionary>) as Number {
    var count = 0;
    for (var i = 0; i < paths.size(); i++) {
        if (LivePublishPaths.LIVE_PATH.equals(paths[i])
                && (livePublisherState(bodies[i])["finished"] as Boolean)) {
            count++;
        }
    }
    return count;
}

// End match publishes the score as it stands once, as finished (#212).
(:test)
function livePublisherControllerPublishesEndMatchOnce(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.pointFor(MatchTeam.US, 0);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(livePublisherFinishedCount(client.paths, client.bodies), 0);
    Test.assert(controller.endMatch(0));
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(LivePublishPaths.LIVE_PATH.equals(client.paths[2]));
    Test.assert(livePublisherState(client.bodies[2])["finished"] as Boolean);
    Test.assert(livePublisherPointsAre(client.bodies[2], "15", "0"));
    Test.assert(livePublisherPairIs(client.bodies[2], "sets", 0, 0));
    client.onResponse(200, {"id" => 1});
    // Nothing more: no second end, no points after it.
    Test.assert(!controller.endMatch(0));
    Test.assertEqual(controller.pointFor(MatchTeam.THEM, 0), MatchEvent.NONE);
    Test.assertEqual(client.paths.size(), 3);
    Test.assertEqual(livePublisherFinishedCount(client.paths, client.bodies), 1);
    stored.restore();
    session.restore();
    return true;
}

// End match while a point is in flight: the finished state waits behind it
// and is sent when it is answered.
(:test)
function livePublisherControllerEndMatchWaitsForThePointInFlight(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.pointFor(MatchTeam.THEM, 0);
    Test.assert(controller.endMatch(0));
    Test.assertEqual(client.paths.size(), 2);
    Test.assertEqual(livePublisherFinishedCount(client.paths, client.bodies), 0);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(livePublisherState(client.bodies[2])["finished"] as Boolean);
    Test.assert(livePublisherPointsAre(client.bodies[2], "0", "15"));
    stored.restore();
    session.restore();
    return true;
}

// End match then Save: the end call goes out only after the final publish
// has been answered, and nothing follows it.
(:test)
function livePublisherControllerEndMatchThenSaveEndsAfterThePublish(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.endMatch(0);
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(controller.live.isInFlight());
    // Save opens Players (the screen closes), then Save match ends it.
    controller.screenClosed();
    controller.finish();
    Test.assertEqual(client.paths.size(), 2);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[2]));
    Test.assert(controller.key.equals(client.bodies[2]["key"] as String));
    client.onResponse(200, {"ok" => true});
    Test.assertEqual(client.paths.size(), 3);
    Test.assertEqual(livePublisherFinishedCount(client.paths, client.bodies), 1);
    stored.restore();
    session.restore();
    return true;
}

// End match then Discard: the end call also waits for the final publish.
(:test)
function livePublisherControllerEndMatchThenDiscardEndsAfterThePublish(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.endMatch(0);
    controller.discard();
    Test.assertEqual(client.paths.size(), 2);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[2]));
    stored.restore();
    session.restore();
    return true;
}

// Undo after End match sends the match as in play again; a resumed match
// that was ended is sent as finished when its screen opens.
(:test)
function livePublisherControllerUndoAndResumeAfterEndMatch(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new FakeApiClient();
    controller.live = new LivePublisher(client, controller.key);
    client.respondWith(200, {"id" => 1});
    controller.screenOpened();
    client.respondWith(200, {"id" => 1});
    controller.endMatch(0);
    Test.assert(livePublisherState(client.lastBody as Dictionary)["finished"] as Boolean);
    client.respondWith(200, {"id" => 1});
    Test.assert(controller.undo());
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(!(livePublisherState(client.lastBody as Dictionary)["finished"] as Boolean));
    controller.endMatch(0);
    controller.leave();

    var resumed = MatchController.resume() as MatchController;
    Test.assert(resumed.isEndedEarly());
    var again = new FakeApiClient();
    resumed.live = new LivePublisher(again, resumed.key);
    resumed.screenOpened();
    Test.assertEqual(again.paths.size(), 1);
    Test.assert(livePublisherState(again.lastBody as Dictionary)["finished"] as Boolean);
    stored.restore();
    session.restore();
    return true;
}

// End match publishes nothing while the watch is unlinked.
(:test)
function livePublisherControllerEndMatchSendsNothingWhenUnlinked(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    TokenStore.clear();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    controller.pointFor(MatchTeam.US, 0);
    Test.assert(controller.endMatch(0));
    controller.finish();
    Test.assertEqual(client.paths.size(), 0);
    stored.restore();
    session.restore();
    return true;
}

// End match publishes nothing with an incomplete lineup.
(:test)
function livePublisherControllerEndMatchSendsNothingWithAnIncompleteLineup(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var partial = new Lineup();
    partial.choose(SyncKeys.PARTNER, new WatchPlayer(2, "Bea"));
    MatchStore.saveLineup(partial);
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    Test.assert(controller.endMatch(0));
    controller.discard();
    Test.assertEqual(client.paths.size(), 0);
    stored.restore();
    session.restore();
    return true;
}

// End match while a point is in flight, then Save: the final state is kept
// through screenClosed() and finish(), and the order is point, final state,
// end (#212 review).
(:test)
function livePublisherControllerEndMatchInFlightThenSaveKeepsTheFinalState(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.pointFor(MatchTeam.US, 0);
    Test.assert(controller.endMatch(0));
    // Save opens Players (the screen closes), then Save match ends it.
    controller.screenClosed();
    controller.finish();
    Test.assert(!MatchStore.hasMatch());
    Test.assertEqual(client.paths.size(), 2);
    // The point is answered: the final state goes out.
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(LivePublishPaths.LIVE_PATH.equals(client.paths[2]));
    Test.assert(livePublisherState(client.bodies[2])["finished"] as Boolean);
    Test.assert(livePublisherPointsAre(client.bodies[2], "15", "0"));
    Test.assert(controller.key.equals(client.bodies[2]["key"] as String));
    // Then the end.
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 4);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[3]));
    client.onResponse(200, {"ok" => true});
    Test.assertEqual(client.paths.size(), 4);
    Test.assertEqual(livePublisherFinishedCount(client.paths, client.bodies), 1);
    stored.restore();
    session.restore();
    return true;
}

// The same with Discard: point, final state, end.
(:test)
function livePublisherControllerEndMatchInFlightThenDiscardKeepsTheFinalState(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.pointFor(MatchTeam.THEM, 0);
    Test.assert(controller.endMatch(0));
    controller.discard();
    Test.assertEqual(client.paths.size(), 2);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(livePublisherState(client.bodies[2])["finished"] as Boolean);
    Test.assert(livePublisherPointsAre(client.bodies[2], "0", "15"));
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 4);
    Test.assert(LivePublishPaths.END_PATH.equals(client.paths[3]));
    stored.restore();
    session.restore();
    return true;
}

// A 401 for the point in flight forgets the account: neither the kept final
// state nor the end is sent.
(:test)
function livePublisherControllerKeptFinalStateIsDroppedOnA401(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.pointFor(MatchTeam.US, 0);
    controller.endMatch(0);
    controller.discard();
    client.onResponse(401, null);
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(!controller.live.isInFlight());
    stored.restore();
    session.restore();
    return true;
}

// A final state kept while the screen is closed is replaced when the screen
// opens again (back from Players) and is sent once.
(:test)
function livePublisherKeptFinalStateIsSentOnceAfterReopen(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    var publisher = new LivePublisher(client, livePublisherKey());
    var match = new PadelMatch(3, true, 0);
    publisher.open(match, false);
    publisher.publish(match, true);
    publisher.closeForSave();
    Test.assert(publisher.open(match, true));
    Test.assertEqual(client.paths.size(), 1);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(livePublisherState(client.bodies[1])["finished"] as Boolean);
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 2);
    stored.restore();
    session.restore();
    return true;
}

// Leave after End match with a point in flight drops the final state: the
// match may be replaced and its live match ended through another publisher
// ("Discard, start new" then Start), and a late final state would bring it
// back (#212 review).
(:test)
function livePublisherControllerLeaveDropsTheFinalState(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.pointFor(MatchTeam.US, 0);
    Test.assert(controller.endMatch(0));
    controller.leave();
    // New match, "Discard, start new", Start: the old live match is ended.
    var other = new FakeApiClient();
    MatchController.endStoredLiveMatch(other);
    Test.assertEqual(other.paths.size(), 1);
    Test.assert(LivePublishPaths.END_PATH.equals(other.paths[0]));
    MatchStore.clear();
    // The old point's answer arrives late: nothing follows it.
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(client.paths.size(), 2);
    Test.assertEqual(livePublisherFinishedCount(client.paths, client.bodies), 0);
    Test.assert(!controller.live.isInFlight());
    stored.restore();
    session.restore();
    return true;
}

// The watch is linked to another account while the final state waits: it
// is not sent under the new token, and the waiting end follows as before.
(:test)
function livePublisherKeptFinalStateIsDroppedForAnotherAccount(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var stored = new StoredMatch();
    var controller = matchControllerNew(3);
    LiveFixtures.link();
    var client = new DeferredApiClient(null);
    controller.live = new LivePublisher(client, controller.key);
    controller.screenOpened();
    client.onResponse(200, {"id" => 1});
    controller.pointFor(MatchTeam.US, 0);
    Test.assert(controller.endMatch(0));
    controller.screenClosed();
    TokenStore.save("other-token", "bo");
    client.onResponse(200, {"id" => 1});
    Test.assertEqual(livePublisherFinishedCount(client.paths, client.bodies), 0);
    Test.assertEqual(client.paths.size(), 2);
    stored.restore();
    session.restore();
    return true;
}
