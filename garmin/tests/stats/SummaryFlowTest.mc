import Toybox.Lang;
import Toybox.Test;

(:test)
function summaryFlowPointsAnUnlinkedWatchToLinkWatch(logger as Test.Logger) as Boolean {
    var flow = new SummaryFlow();
    Test.assert(!flow.start("https://padel.example.com", false, SummaryFixtures.summary()));
    Test.assertEqual(flow.state, StatsState.UNPAIRED);
    Test.assert(flow.summary == null);
    Test.assert(!flow.canRetry());
    return true;
}

(:test)
function summaryFlowAsksForTheServerEvenWithACache(logger as Test.Logger) as Boolean {
    var flow = new SummaryFlow();
    var cached = SummaryFixtures.summary();
    cached.savedAt = 1000;
    Test.assert(!flow.start(null, true, cached));
    Test.assertEqual(flow.state, StatsState.NO_SERVER);
    Test.assert(flow.summary == cached);
    // The screen shows the "set the server" message, not the cache.
    Test.assert(!flow.showsSummary());
    Test.assertEqual(flow.ageSeconds(1600) as Number, 600);
    return true;
}

(:test)
function summaryFlowLoadsAFreshSummary(logger as Test.Logger) as Boolean {
    var flow = new SummaryFlow();
    Test.assert(flow.start("https://padel.example.com", true, null));
    Test.assertEqual(flow.state, StatsState.LOADING);
    Test.assert(flow.ageSeconds(5) == null);
    var fresh = flow.onResponse(new ApiResult(200, SummaryFixtures.body()), 5000);
    Test.assert(fresh != null);
    Test.assertEqual(flow.state, StatsState.LOADED);
    Test.assert(flow.summary == fresh);
    Test.assertEqual((fresh as WatchSummary).savedAt as Number, 5000);
    Test.assertEqual(flow.ageSeconds(5030) as Number, 30);
    Test.assert(!flow.canRetry());
    return true;
}

(:test)
function summaryFlowFallsBackToTheCacheOffline(logger as Test.Logger) as Boolean {
    var flow = new SummaryFlow();
    var cached = SummaryFixtures.summary();
    cached.savedAt = 1000;
    Test.assert(flow.start("https://padel.example.com", true, cached));
    // The cache is shown while loading.
    Test.assert(flow.summary == cached);
    Test.assert(flow.onResponse(new ApiResult(-104, null), 4600) == null);
    Test.assertEqual(flow.state, StatsState.OFFLINE);
    Test.assert(flow.summary == cached);
    Test.assertEqual(flow.ageSeconds(4600) as Number, 3600);
    Test.assert(flow.canRetry());
    // A server error or an unreadable body also falls back to the cache.
    Test.assert(flow.start("https://padel.example.com", true, null));
    Test.assert(flow.onResponse(new ApiResult(200, {"me" => {}}), 4700) == null);
    Test.assertEqual(flow.state, StatsState.OFFLINE);
    Test.assert(flow.summary == cached);
    return true;
}

(:test)
function summaryFlowReportsFailuresWithoutACache(logger as Test.Logger) as Boolean {
    var flow = new SummaryFlow();
    flow.start("https://padel.example.com", true, null);
    flow.onResponse(new ApiResult(-2, null), 10);
    Test.assertEqual(flow.state, StatsState.NO_CONNECTION);
    Test.assert(flow.canRetry());
    flow.start("https://padel.example.com", true, null);
    flow.onResponse(new ApiResult(500, {"error" => "Internal server error"}), 10);
    Test.assertEqual(flow.state, StatsState.ERROR);
    Test.assert(flow.canRetry());
    Test.assert(flow.summary == null);
    return true;
}

(:test)
function summaryFlowForgetsTheStatsOn401(logger as Test.Logger) as Boolean {
    var flow = new SummaryFlow();
    flow.start("https://padel.example.com", true, SummaryFixtures.summary());
    Test.assert(flow.onResponse(new ApiResult(401, {"error" => "Unauthorized"}), 10) == null);
    Test.assertEqual(flow.state, StatsState.UNPAIRED);
    Test.assert(flow.summary == null);
    return true;
}

(:test)
function summaryFlowIgnoresAResponseAfterCancel(logger as Test.Logger) as Boolean {
    var flow = new SummaryFlow();
    flow.start("https://padel.example.com", true, null);
    flow.cancel();
    Test.assertEqual(flow.state, StatsState.IDLE);
    Test.assert(flow.onResponse(new ApiResult(200, SummaryFixtures.body()), 10) == null);
    Test.assertEqual(flow.state, StatsState.IDLE);
    Test.assert(flow.summary == null);
    // Cancel has no effect once loading has ended.
    flow.start("https://padel.example.com", true, null);
    flow.onResponse(new ApiResult(500, null), 10);
    flow.cancel();
    Test.assertEqual(flow.state, StatsState.ERROR);
    return true;
}

(:test)
function summaryFlowShowsTheSummaryOnlyWhenItCan(logger as Test.Logger) as Boolean {
    var flow = new SummaryFlow();
    Test.assert(!flow.showsSummary());
    var cached = SummaryFixtures.summary();
    cached.savedAt = 1000;
    // Loading with a cache: the cache is shown.
    Test.assert(flow.start("https://padel.example.com", true, cached));
    Test.assert(flow.showsSummary());
    // Offline with the cache.
    flow.onResponse(new ApiResult(-104, null), 2000);
    Test.assertEqual(flow.state, StatsState.OFFLINE);
    Test.assert(flow.showsSummary());
    // Loaded.
    Test.assert(flow.start("https://padel.example.com", true, cached));
    flow.onResponse(new ApiResult(200, SummaryFixtures.body()), 3000);
    Test.assertEqual(flow.state, StatsState.LOADED);
    Test.assert(flow.showsSummary());
    // Unlinked.
    flow.start("https://padel.example.com", false, cached);
    Test.assert(!flow.showsSummary());
    return true;
}
