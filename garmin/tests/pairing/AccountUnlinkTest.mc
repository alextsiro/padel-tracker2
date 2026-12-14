import Toybox.Lang;
import Toybox.Test;

(:test)
function accountUnlinkForgetsTheTokenAndTheCachedSummary(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    var cache = new StoredSummaryCache();
    var syncData = new StoredSyncData();
    TokenStore.save("test-token", "ana");
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    Test.assert(SummaryCache.load("ana") != null);
    PlayerCache.save([new WatchPlayer(2, "Bea")] as Array<WatchPlayer>, "ana");
    Test.assertEqual(PlayerCache.load("ana").size(), 1);

    AccountUnlink.forget();
    Test.assert(!TokenStore.isPaired());
    Test.assert(TokenStore.token() == null);
    Test.assert(SummaryCache.load("ana") == null);
    Test.assertEqual(PlayerCache.load("ana").size(), 0);
    syncData.restore();
    cache.restore();
    saved.restore();
    return true;
}
