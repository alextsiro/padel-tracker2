import Toybox.Lang;
import Toybox.Test;

(:test)
function matchSetupDefaults(logger as Test.Logger) as Boolean {
    var setup = new MatchSetup();
    var match = setup.newMatch();
    Test.assert(match.isGoldenPoint());
    Test.assertEqual(match.bestOf(), 3);
    Test.assertEqual(match.server(), MatchTeam.US);
    return true;
}

(:test)
function matchSetupTogglesEveryOption(logger as Test.Logger) as Boolean {
    var setup = new MatchSetup();
    setup.toggleDecidingPoint();
    setup.toggleSets();
    setup.toggleFirstServer();
    var match = setup.newMatch();
    Test.assert(!match.isGoldenPoint());
    Test.assertEqual(match.bestOf(), 1);
    Test.assertEqual(match.server(), MatchTeam.THEM);

    setup.toggleDecidingPoint();
    setup.toggleSets();
    setup.toggleFirstServer();
    Test.assert(setup.goldenPoint);
    Test.assertEqual(setup.bestOf, 3);
    Test.assertEqual(setup.firstServer, MatchTeam.US);
    return true;
}

// #191: unlinked, there is no Players entry and Start begins at once (the
// players are chosen at Save, as before).
(:test)
function matchSetupUnlinkedStartsWithoutPlayers(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.clear();
    var setup = new MatchSetup();
    Test.assert(setup.lineup == null);
    Test.assert(setup.canStart());
    Test.assert(setup.chosenLineup() == null);
    session.restore();
    return true;
}

// #191: linked, Start begins only once all three players are chosen.
(:test)
function matchSetupLinkedNeedsThreePlayers(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var setup = new MatchSetup();
    var lineup = setup.lineup as Lineup;
    Test.assertEqual(lineup.count(), 0);
    Test.assert(!setup.canStart());
    Test.assert(setup.chosenLineup() == null);
    lineup.choose(SyncKeys.PARTNER, new WatchPlayer(2, "Bea"));
    Test.assert(!setup.canStart());
    lineup.choose(SyncKeys.OPPONENT_1, new WatchPlayer(3, "Cy"));
    Test.assert(!setup.canStart());
    Test.assertEqual((setup.chosenLineup() as Lineup).count(), 2);
    lineup.choose(SyncKeys.OPPONENT_2, new WatchPlayer(null, "Guest 1"));
    Test.assert(setup.canStart());
    Test.assert((setup.chosenLineup() as Lineup).isComplete());
    session.restore();
    return true;
}

// #191: players chosen from one account's list are not kept when that
// account is forgotten (a 401 while choosing) or replaced before Start.
(:test)
function matchSetupDropsPlayersOfAnotherAccount(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var setup = new MatchSetup();
    (setup.lineup as Lineup).choose(SyncKeys.PARTNER, new WatchPlayer(2, "Bea"));
    Test.assert(setup.chosenLineup() != null);
    TokenStore.save("other-token", "bo");
    Test.assert(setup.chosenLineup() == null);
    TokenStore.clear();
    Test.assert(setup.chosenLineup() == null);
    session.restore();
    return true;
}
