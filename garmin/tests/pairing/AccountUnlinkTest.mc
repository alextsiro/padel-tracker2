import Toybox.Lang;
import Toybox.Test;

(:test)
function accountUnlinkForgetsTheTokenAndTheCachedSummary(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("test-token", "ana");
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    Test.assert(SummaryCache.load("ana") != null);

    AccountUnlink.forget();
    Test.assert(!TokenStore.isPaired());
    Test.assert(TokenStore.token() == null);
    Test.assert(SummaryCache.load("ana") == null);
    cache.restore();
    saved.restore();
    return true;
}
