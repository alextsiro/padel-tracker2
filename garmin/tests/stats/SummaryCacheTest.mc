import Toybox.Application;
import Toybox.Lang;
import Toybox.Test;

(:test)
function summaryCacheSavesAndLoadsForTheSameUser(logger as Test.Logger) as Boolean {
    var saved = new StoredSummaryCache();
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1700000000;
    SummaryCache.save(summary, "ana");
    var loaded = SummaryCache.load("ana");
    Test.assert(loaded != null);
    var cached = loaded as WatchSummary;
    Test.assertEqual(cached.savedAt as Number, 1700000000);
    Test.assertEqual(cached.rank as Number, 3);
    Test.assertEqual(cached.points, 7);
    Test.assertEqual(cached.top.size(), 3);
    saved.restore();
    return true;
}

(:test)
function summaryCacheIgnoresAnotherAccount(logger as Test.Logger) as Boolean {
    var saved = new StoredSummaryCache();
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1700000000;
    SummaryCache.save(summary, "ana");
    Test.assert(SummaryCache.load("bea") == null);
    Test.assert(SummaryCache.load(null) == null);
    saved.restore();
    return true;
}

(:test)
function summaryCacheIsEmptyAfterClear(logger as Test.Logger) as Boolean {
    var saved = new StoredSummaryCache();
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1700000000;
    SummaryCache.save(summary, "ana");
    SummaryCache.clear();
    Test.assert(SummaryCache.load("ana") == null);
    saved.restore();
    return true;
}

(:test)
function summaryCacheIgnoresUnreadableValues(logger as Test.Logger) as Boolean {
    var saved = new StoredSummaryCache();
    Application.Storage.setValue(StatsKeys.CACHE_KEY, "garbage");
    Test.assert(SummaryCache.load("ana") == null);
    var badTime = {"user" => "ana", "at" => "soon", "summary" => {}} as Dictionary;
    Application.Storage.setValue(StatsKeys.CACHE_KEY, badTime as Application.Storage.ValueType);
    Test.assert(SummaryCache.load("ana") == null);
    var badSummary = {"user" => "ana", "at" => 5, "summary" => {}} as Dictionary;
    Application.Storage.setValue(StatsKeys.CACHE_KEY, badSummary as Application.Storage.ValueType);
    Test.assert(SummaryCache.load("ana") == null);
    saved.restore();
    return true;
}
