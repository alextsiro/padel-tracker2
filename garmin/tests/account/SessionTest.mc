import Toybox.Lang;
import Toybox.Test;

(:test)
function sessionForgetClearsTheTokenAndEveryAccountCache(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var cache = new StoredSummaryCache();
    var sync = new StoredSyncData();
    sync.clear();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(7);
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    PlayerCache.save([new WatchPlayer(2, "Bea")] as Array<WatchPlayer>, "ana");
    Test.assert(SummaryCache.load("ana") != null);
    Test.assertEqual(PlayerCache.load("ana").size(), 1);

    Session.forget();

    Test.assert(!TokenStore.isPaired());
    Test.assert(TokenStore.token() == null);
    Test.assert(TokenStore.username() == null);
    // The user id goes too, so it is never sent for the next account (#156).
    Test.assert(TokenStore.userId() == null);
    Test.assert(SummaryCache.load("ana") == null);
    Test.assertEqual(PlayerCache.load("ana").size(), 0);
    sync.restore();
    cache.restore();
    session.restore();
    return true;
}

(:test)
function sessionForgetKeepsUnsentMatchesAndTheCurrentMatch(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var sync = new StoredSyncData();
    var stored = new StoredMatch();
    sync.clear();
    TokenStore.save("test-token", "ana");
    MatchQueue.put(SyncFixtures.entry("k1"));
    MatchStore.save(new PadelMatch(3, false, 1), false);
    MatchStore.saveKey("k2");

    Session.forget();

    // Unsent matches are user data that exist nowhere else (after a relink
    // to another account they are not sent, see MatchSyncAccountTest); the
    // current match has no account.
    Test.assertEqual(MatchQueue.count(), 1);
    Test.assert(MatchQueue.find("k1") != null);
    Test.assert(MatchStore.hasMatch());
    Test.assert("k2".equals(MatchStore.key() as String));
    stored.restore();
    sync.restore();
    session.restore();
    return true;
}

(:test)
function sessionForgetWorksWhenNothingIsStored(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var cache = new StoredSummaryCache();
    var sync = new StoredSyncData();
    sync.clear();
    TokenStore.clear();
    SummaryCache.clear();

    Session.forget();
    Session.forget();

    Test.assert(!TokenStore.isPaired());
    Test.assert(SummaryCache.load("ana") == null);
    Test.assertEqual(PlayerCache.load("ana").size(), 0);
    sync.restore();
    cache.restore();
    session.restore();
    return true;
}
