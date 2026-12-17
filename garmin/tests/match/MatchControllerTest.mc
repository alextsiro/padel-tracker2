import Toybox.Application;
import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for MatchController (garmin/source/match/MatchController.mc).

// A new best-of-1, golden point match with "Us" serving.
(:debug)
function matchControllerNew(bestOf as Number) as MatchController {
    var setup = new MatchSetup();
    if (bestOf == 1) {
        setup.toggleSets();
    }
    return MatchController.start(setup);
}

// The team wins `count` points in a row; returns the event of the last one.
(:debug)
function matchControllerPoints(controller as MatchController, team as Number, count as Number) as Number {
    var event = MatchEvent.NONE;
    for (var i = 0; i < count; i++) {
        event = controller.pointFor(team, 0);
    }
    return event;
}

(:test)
function matchControllerPointForUs(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    Test.assertEqual(controller.pointFor(MatchTeam.US, 0), MatchEvent.POINT);
    Test.assertEqual(controller.match.pointScore(MatchTeam.US), 15);
    Test.assertEqual(controller.match.pointScore(MatchTeam.THEM), 0);
    saved.restore();
    return true;
}

(:test)
function matchControllerPointForThem(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    Test.assertEqual(controller.pointFor(MatchTeam.THEM, 0), MatchEvent.POINT);
    Test.assertEqual(controller.match.pointScore(MatchTeam.THEM), 15);
    Test.assertEqual(controller.match.pointScore(MatchTeam.US), 0);
    saved.restore();
    return true;
}

(:test)
function matchControllerSavesAfterEveryPoint(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    var stored = MatchStore.load();
    Test.assert(stored != null);
    Test.assertEqual((stored as PadelMatch).pointCount(), 0);
    controller.pointFor(MatchTeam.US, 0);
    controller.pointFor(MatchTeam.THEM, 0);
    stored = MatchStore.load();
    Test.assertEqual((stored as PadelMatch).pointCount(), 2);
    saved.restore();
    return true;
}

(:test)
function matchControllerReportsGameSetAndMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(1);
    Test.assertEqual(matchControllerPoints(controller, MatchTeam.US, 3), MatchEvent.POINT);
    Test.assertEqual(controller.pointFor(MatchTeam.US, 0), MatchEvent.GAME);
    // Four more love games: 5-0.
    Test.assertEqual(matchControllerPoints(controller, MatchTeam.US, 16), MatchEvent.GAME);
    Test.assert(!controller.isOver());
    // The sixth game wins the only set and the match.
    Test.assertEqual(matchControllerPoints(controller, MatchTeam.US, 4), MatchEvent.MATCH);
    Test.assert(controller.isOver());
    Test.assert(!controller.isEndedEarly());
    Test.assert(controller.match.winner() == MatchTeam.US);
    // No more points once the match is over.
    Test.assertEqual(controller.pointFor(MatchTeam.THEM, 0), MatchEvent.NONE);
    Test.assertEqual(controller.match.pointCount(), 24);
    saved.restore();
    return true;
}

(:test)
function matchControllerReportsASetInBestOfThree(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    matchControllerPoints(controller, MatchTeam.THEM, 20);
    Test.assertEqual(matchControllerPoints(controller, MatchTeam.THEM, 4), MatchEvent.SET);
    Test.assertEqual(controller.match.sets(MatchTeam.THEM), 1);
    Test.assert(!controller.isOver());
    saved.restore();
    return true;
}

(:test)
function matchControllerUndoesTheLastPoint(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    Test.assert(!controller.undo());
    controller.pointFor(MatchTeam.US, 0);
    controller.pointFor(MatchTeam.THEM, 0);
    Test.assert(controller.undo());
    Test.assertEqual(controller.match.pointCount(), 1);
    Test.assertEqual(controller.match.pointScore(MatchTeam.US), 15);
    Test.assertEqual(controller.match.pointScore(MatchTeam.THEM), 0);
    Test.assertEqual((MatchStore.load() as PadelMatch).pointCount(), 1);
    saved.restore();
    return true;
}

(:test)
function matchControllerUndoReopensAWonMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(1);
    matchControllerPoints(controller, MatchTeam.US, 24);
    Test.assert(controller.isOver());
    Test.assert(controller.undo());
    Test.assert(!controller.isOver());
    Test.assertEqual(controller.match.games(MatchTeam.US), 5);
    saved.restore();
    return true;
}

(:test)
function matchControllerEndsTheMatchEarly(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    controller.pointFor(MatchTeam.US, 0);
    Test.assert(controller.endMatch(0));
    Test.assert(controller.isOver());
    Test.assert(controller.isEndedEarly());
    Test.assert(MatchStore.isEnded());
    // No points after the end, and it cannot end twice.
    Test.assertEqual(controller.pointFor(MatchTeam.US, 0), MatchEvent.NONE);
    Test.assert(!controller.endMatch(0));
    // Undo goes back to scoring and keeps the point.
    Test.assert(controller.undo());
    Test.assert(!controller.isOver());
    Test.assert(!MatchStore.isEnded());
    Test.assertEqual(controller.match.pointCount(), 1);
    saved.restore();
    return true;
}

(:test)
function matchControllerCannotEndAWonMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(1);
    matchControllerPoints(controller, MatchTeam.THEM, 24);
    Test.assert(!controller.endMatch(0));
    Test.assert(!controller.isEndedEarly());
    saved.restore();
    return true;
}

(:test)
function matchControllerDiscardsTheMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    controller.pointFor(MatchTeam.US, 0);
    controller.discard();
    Test.assert(MatchStore.load() == null);
    Test.assert(MatchController.resume() == null);
    saved.restore();
    return true;
}

(:test)
function matchControllerFinishClearsTheStoredMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(1);
    matchControllerPoints(controller, MatchTeam.US, 24);
    controller.finish();
    Test.assert(MatchController.resume() == null);
    saved.restore();
    return true;
}

(:test)
function matchControllerResumesAStoredMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var setup = new MatchSetup();
    setup.toggleDecidingPoint();
    setup.toggleFirstServer();
    var controller = MatchController.start(setup);
    controller.pointFor(MatchTeam.THEM, 0);
    controller.pointFor(MatchTeam.THEM, 0);
    controller.pointFor(MatchTeam.US, 0);

    var resumed = MatchController.resume();
    Test.assert(resumed != null);
    var match = (resumed as MatchController).match;
    Test.assertEqual(match.pointCount(), 3);
    Test.assertEqual(match.pointScore(MatchTeam.THEM), 30);
    Test.assertEqual(match.pointScore(MatchTeam.US), 15);
    Test.assert(!match.isGoldenPoint());
    Test.assertEqual(match.server(), MatchTeam.THEM);
    Test.assert(!(resumed as MatchController).isOver());
    saved.restore();
    return true;
}

(:test)
function matchControllerResumesAnEndedMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    controller.pointFor(MatchTeam.US, 0);
    controller.endMatch(0);
    var resumed = MatchController.resume() as MatchController;
    Test.assert(resumed.isOver());
    Test.assert(resumed.isEndedEarly());
    saved.restore();
    return true;
}

(:test)
function matchControllerResumesNothingWhenStorageIsEmpty(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    MatchStore.clear();
    Test.assert(MatchController.resume() == null);
    Test.assert(!MatchStore.isEnded());
    saved.restore();
    return true;
}

// #142: a tap right after the match point must not save the match. The
// clock is passed in, so the edges are exact: refused up to 1499 ms after
// the match point, allowed from 1500 ms.
(:test)
function matchControllerIgnoresSaveRightAfterTheMatchPoint(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(1);
    Test.assert(!controller.canFinish(0));
    matchControllerPoints(controller, MatchTeam.US, 23);
    Test.assert(!controller.canFinish(100000));
    var endedAt = 50000;
    Test.assertEqual(controller.pointFor(MatchTeam.US, endedAt), MatchEvent.MATCH);
    Test.assert(!controller.canFinish(endedAt));
    Test.assert(!controller.canFinish(endedAt + 1499));
    // The match is still stored: nothing was saved or cleared.
    Test.assert(MatchController.hasStoredMatch());
    Test.assert(controller.canFinish(endedAt + 1500));
    Test.assertEqual(MatchTiming.RESULT_GUARD_MS, 1500);
    saved.restore();
    return true;
}

(:test)
function matchControllerIgnoresSaveRightAfterEndMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    controller.pointFor(MatchTeam.THEM, 0);
    var endedAt = 70000;
    Test.assert(controller.endMatch(endedAt));
    Test.assert(!controller.canFinish(endedAt));
    Test.assert(!controller.canFinish(endedAt + 1499));
    Test.assert(controller.canFinish(endedAt + 1500));
    // Back to scoring: nothing to save until it ends again.
    controller.undo();
    Test.assert(!controller.canFinish(endedAt + 1500));
    // Ending again starts the guard again.
    Test.assert(controller.endMatch(endedAt + 5000));
    Test.assert(!controller.canFinish(endedAt + 6499));
    Test.assert(controller.canFinish(endedAt + 6500));
    saved.restore();
    return true;
}

(:test)
function matchControllerAllowsSaveAtOnceForAResumedResult(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(1);
    matchControllerPoints(controller, MatchTeam.US, 24);
    var resumed = MatchController.resume() as MatchController;
    Test.assert(resumed.canFinish(0));
    saved.restore();
    return true;
}

// #142: New match with a stored match asks first.
(:test)
function matchControllerReportsAStoredMatchBeforeANewOne(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    MatchStore.clear();
    Test.assert(!MatchController.hasStoredMatch());
    var controller = matchControllerNew(3);
    controller.pointFor(MatchTeam.US, 0);
    Test.assert(MatchController.hasStoredMatch());
    // Asking does not change the stored match.
    Test.assertEqual((MatchStore.load() as PadelMatch).pointCount(), 1);
    controller.discard();
    Test.assert(!MatchController.hasStoredMatch());
    saved.restore();
    return true;
}

// #142: Leave keeps the match resumable. Every change is already saved, so
// Leave is mostly navigation; leave() saves once more, which this test
// checks by losing the stored copy first (it fails without leave()).
(:test)
function matchControllerLeaveKeepsTheMatchResumable(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(3);
    controller.pointFor(MatchTeam.US, 0);
    controller.pointFor(MatchTeam.US, 0);
    controller.endMatch(0);
    MatchStore.clear();
    controller.leave();
    Test.assert(MatchController.hasStoredMatch());
    var resumed = MatchController.resume() as MatchController;
    Test.assertEqual(resumed.match.pointCount(), 2);
    Test.assert(resumed.isEndedEarly());
    saved.restore();
    return true;
}

// #100: the idempotency key is made once when the match starts and stored
// with it.
(:test)
function matchControllerKeepsTheMatchKey(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var controller = matchControllerNew(1);
    Test.assert(MatchKey.isValid(controller.key));
    Test.assert(controller.key.equals(MatchStore.key() as String));
    matchControllerPoints(controller, MatchTeam.US, 24);
    var resumed = MatchController.resume() as MatchController;
    Test.assert(controller.key.equals(resumed.key));
    var queued = resumed.toQueued();
    Test.assert(controller.key.equals(queued.key));
    Test.assertEqual(queued.setsUs, 1);
    Test.assertEqual(queued.setsThem, 0);
    // A new match gets a new key.
    controller.finish();
    Test.assert(MatchStore.key() == null);
    var next = matchControllerNew(1);
    Test.assert(!next.key.equals(controller.key));
    saved.restore();
    return true;
}

(:test)
function matchControllerGivesAKeyToAnOlderStoredMatch(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    matchControllerNew(3);
    Application.Storage.deleteValue("currentMatchKey");
    var resumed = MatchController.resume() as MatchController;
    Test.assert(MatchKey.isValid(resumed.key));
    Test.assert(resumed.key.equals(MatchStore.key() as String));
    saved.restore();
    return true;
}

// #142: "Discard, start new" keeps the stored match until Start: the prompt
// and the setup change nothing, Start replaces it.
(:test)
function matchControllerReplacesTheStoredMatchOnlyOnStart(logger as Test.Logger) as Boolean {
    var saved = new StoredMatch();
    var previous = matchControllerNew(3);
    previous.pointFor(MatchTeam.US, 0);
    previous.endMatch(0);
    // The setup is open (or closed with Back): the match is still there.
    var setup = new MatchSetup();
    setup.toggleSets();
    Test.assert(MatchController.hasStoredMatch());
    Test.assertEqual((MatchController.resume() as MatchController).match.pointCount(), 1);
    // Start replaces it, ended flag included.
    MatchController.start(setup);
    var resumed = MatchController.resume() as MatchController;
    Test.assertEqual(resumed.match.pointCount(), 0);
    Test.assert(!resumed.isOver());
    // ... and the new match has its own idempotency key (#100).
    Test.assert(!resumed.key.equals(previous.key));
    saved.restore();
    return true;
}

// #191: on a linked watch the players chosen at setup are kept with the
// match, survive leaving and resuming, and fill the Players screen at Save.
(:test)
function matchControllerCarriesTheSetupLineupToSave(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(7);
    var setup = new MatchSetup();
    setup.toggleSets();
    setup.lineup = SyncFixtures.lineup();
    Test.assert(setup.canStart());
    var controller = MatchController.start(setup);
    matchControllerPoints(controller, MatchTeam.US, 24);
    controller.leave();

    var resumed = MatchController.resume() as MatchController;
    var entry = resumed.toQueued();
    Test.assert(entry.lineup.isComplete());
    Test.assertEqual((entry.lineup.get(SyncKeys.PARTNER) as WatchPlayer).id as Number, 2);
    Test.assertEqual((entry.lineup.get(SyncKeys.OPPONENT_1) as WatchPlayer).id as Number, 3);
    Test.assert("Guest 1".equals((entry.lineup.get(SyncKeys.OPPONENT_2) as WatchPlayer).name));
    Test.assertEqual(entry.accountId as Number, 7);
    // Saving the match clears the lineup with it.
    resumed.finish();
    Test.assert(MatchStore.lineup() == null);
    saved.restore();
    session.restore();
    return true;
}

// #191: started without (all) players, the chosen ones are kept and the rest
// are asked at Save; with none chosen nothing is stored.
(:test)
function matchControllerStartsWithoutAllPlayers(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var setup = new MatchSetup();
    MatchController.start(setup);
    Test.assert(Application.Storage.getValue(SyncKeys.LINEUP_KEY) == null);
    Test.assertEqual((MatchController.resume() as MatchController).toQueued().lineup.count(), 0);

    (setup.lineup as Lineup).choose(SyncKeys.OPPONENT_1, new WatchPlayer(3, "Cy"));
    var controller = MatchController.start(setup);
    var entry = controller.toQueued();
    Test.assertEqual(entry.lineup.count(), 1);
    Test.assert(!entry.lineup.isComplete());
    saved.restore();
    session.restore();
    return true;
}

// #191: unlinked, nothing changes: no lineup is kept and Save starts empty.
(:test)
function matchControllerUnlinkedKeepsNoLineup(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    TokenStore.clear();
    var controller = MatchController.start(new MatchSetup());
    Test.assert(Application.Storage.getValue(SyncKeys.LINEUP_KEY) == null);
    var entry = controller.toQueued();
    Test.assertEqual(entry.lineup.count(), 0);
    Test.assert(entry.accountName == null);
    saved.restore();
    session.restore();
    return true;
}

// #191: when another account is linked during the match, Save opens with no
// players (the lineup was picked from the other account's list).
(:test)
function matchControllerDropsTheLineupOnAccountChange(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var setup = new MatchSetup();
    setup.lineup = SyncFixtures.lineup();
    var controller = MatchController.start(setup);
    TokenStore.save("other-token", "bo");
    var entry = controller.toQueued();
    Test.assertEqual(entry.lineup.count(), 0);
    Test.assert("bo".equals(entry.accountName as String));
    // The match itself is kept.
    Test.assert(MatchController.hasStoredMatch());
    saved.restore();
    session.restore();
    return true;
}
