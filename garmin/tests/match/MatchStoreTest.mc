import Toybox.Application;
import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for the players MatchStore keeps with the current match
// (#191, garmin/source/match/MatchStore.mc).

(:test)
function matchStoreKeepsTheLineupUntilTheMatchIsCleared(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(7);
    MatchStore.clear();
    Test.assert(MatchStore.lineup() == null);
    MatchStore.save(new PadelMatch(3, true, MatchTeam.US), false);
    MatchStore.saveLineup(SyncFixtures.lineup());

    var lineup = MatchStore.lineup() as Lineup;
    Test.assert(lineup.isComplete());
    Test.assertEqual((lineup.get(SyncKeys.PARTNER) as WatchPlayer).id as Number, 2);
    Test.assert((lineup.get(SyncKeys.OPPONENT_2) as WatchPlayer).isGuest());
    // Reading it does not use it up.
    Test.assert(MatchStore.lineup() != null);

    MatchStore.clear();
    Test.assert(MatchStore.lineup() == null);
    Test.assert(Application.Storage.getValue(SyncKeys.LINEUP_KEY) == null);
    saved.restore();
    session.restore();
    return true;
}

(:test)
function matchStoreKeepsAPartialLineup(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var partial = new Lineup();
    partial.choose(SyncKeys.OPPONENT_1, new WatchPlayer(3, "Cy"));
    MatchStore.saveLineup(partial);
    var lineup = MatchStore.lineup() as Lineup;
    Test.assertEqual(lineup.count(), 1);
    Test.assert(!lineup.isComplete());
    Test.assert(lineup.get(SyncKeys.OPPONENT_1) != null);
    saved.restore();
    session.restore();
    return true;
}

// The lineup comes from the linked account's player list: it is dropped
// when another account is linked or none is.
(:test)
function matchStoreDropsTheLineupOfAnotherAccount(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(7);
    MatchStore.saveLineup(SyncFixtures.lineup());
    TokenStore.save("other-token", "bo");
    Test.assert(MatchStore.lineup() == null);
    // It is gone, not hidden: linking "ana" again does not bring it back.
    Test.assert(Application.Storage.getValue(SyncKeys.LINEUP_KEY) == null);
    TokenStore.save("test-token", "ana");
    Test.assert(MatchStore.lineup() == null);

    // Another user id under the same username is another account.
    TokenStore.saveUserId(7);
    MatchStore.saveLineup(SyncFixtures.lineup());
    TokenStore.saveUserId(8);
    Test.assert(MatchStore.lineup() == null);

    // Unlinked.
    TokenStore.saveUserId(7);
    MatchStore.saveLineup(SyncFixtures.lineup());
    TokenStore.clear();
    Test.assert(MatchStore.lineup() == null);
    saved.restore();
    session.restore();
    return true;
}

// Saved before the user id was known: matched by username, also once the
// id is known.
(:test)
function matchStoreMatchesTheLineupByUsernameWithoutAnId(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    TokenStore.save("test-token", "ana");
    MatchStore.saveLineup(SyncFixtures.lineup());
    Test.assert(MatchStore.lineup() != null);
    TokenStore.saveUserId(7);
    Test.assert(MatchStore.lineup() != null);
    TokenStore.save("other-token", "bo");
    Test.assert(MatchStore.lineup() == null);
    // Unreadable data is no lineup.
    Application.Storage.setValue(SyncKeys.LINEUP_KEY, "garbage");
    Test.assert(MatchStore.lineup() == null);
    saved.restore();
    session.restore();
    return true;
}

// Unlink (or a 401) forgets the lineup but keeps the match being played.
(:test)
function matchStoreLineupIsForgottenWithTheAccount(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var saved = new StoredMatch();
    var cache = new StoredSummaryCache();
    var sync = new StoredSyncData();
    TokenStore.save("test-token", "ana");
    MatchStore.save(new PadelMatch(3, true, MatchTeam.US), false);
    MatchStore.saveLineup(SyncFixtures.lineup());
    Session.forget();
    Test.assert(Application.Storage.getValue(SyncKeys.LINEUP_KEY) == null);
    Test.assert(MatchStore.hasMatch());
    TokenStore.save("test-token", "ana");
    Test.assert(MatchStore.lineup() == null);
    sync.restore();
    cache.restore();
    saved.restore();
    session.restore();
    return true;
}
