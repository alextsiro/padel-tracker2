import Toybox.Application;
import Toybox.Lang;
import Toybox.Test;

(:test)
function statsControllerCachesAFreshSummary(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("test-token", "ana");
    SummaryCache.clear();
    var client = new FakeSummaryClient();
    client.respondWith(200, SummaryFixtures.body());
    var counter = new CallCounter();
    var controller = new StatsController(client, counter.method(:onCall));
    controller.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(StatsKeys.SUMMARY_PATH.equals(client.paths[0]));
    Test.assertEqual(controller.flow.state, StatsState.LOADED);
    var cached = SummaryCache.load("ana");
    Test.assert(cached != null);
    Test.assertEqual((cached as WatchSummary).points, 7);
    // Redrawn after the response and after starting.
    Test.assertEqual(counter.calls, 2);
    cache.restore();
    session.restore();
    return true;
}

(:test)
function statsControllerShowsTheCacheOffline(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("test-token", "ana");
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    var client = new FakeSummaryClient();
    client.respondWith(-104, null);
    var controller = new StatsController(client, null);
    controller.start();
    Test.assertEqual(controller.flow.state, StatsState.OFFLINE);
    Test.assertEqual((controller.flow.summary as WatchSummary).savedAt as Number, 1000);
    // The cache is kept.
    Test.assert(SummaryCache.load("ana") != null);
    cache.restore();
    session.restore();
    return true;
}

(:test)
function statsControllerSendsNothingWhenUnlinked(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.clear();
    var client = new FakeSummaryClient();
    var controller = new StatsController(client, null);
    controller.start();
    Test.assertEqual(controller.flow.state, StatsState.UNPAIRED);
    Test.assertEqual(client.paths.size(), 0);
    var noServer = new StatsController(null, null);
    TokenStore.save("test-token", "ana");
    noServer.start();
    Test.assertEqual(noServer.flow.state, StatsState.NO_SERVER);
    session.restore();
    return true;
}

(:test)
function statsControllerForgetsEverythingOn401(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("test-token", "ana");
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    var client = new FakeSummaryClient();
    client.respondWith(401, {"error" => "Unauthorized"});
    var counter = new CallCounter();
    var controller = new StatsController(client, counter.method(:onCall));
    controller.start();
    Test.assertEqual(controller.flow.state, StatsState.UNPAIRED);
    Test.assert(!TokenStore.isPaired());
    Test.assert(Application.Storage.getValue(StatsKeys.CACHE_KEY) == null);
    // No redraw: the view is dropped on a 401 (here before start() ends).
    Test.assertEqual(counter.calls, 0);
    cache.restore();
    session.restore();
    return true;
}

(:test)
function statsControllerStopsRedrawingAfterCancel(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var counter = new CallCounter();
    var controller = new StatsController(new FakeSummaryClient(), counter.method(:onCall));
    controller.start();
    Test.assertEqual(counter.calls, 1);
    controller.cancel();
    controller.onSummaryResponse(new ApiResult(200, SummaryFixtures.body()));
    Test.assertEqual(counter.calls, 1);
    Test.assertEqual(controller.flow.state, StatsState.IDLE);
    session.restore();
    return true;
}

(:test)
function statsControllerIgnoresALate401AfterClosing(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("test-token", "ana");
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    var linkWatch = new CallCounter();
    var client = new DeferredApiClient(linkWatch.method(:onCall));
    var redraws = new CallCounter();
    var controller = new StatsController(client, redraws.method(:onCall));
    controller.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(controller.flow.state, StatsState.LOADING);
    Test.assertEqual(redraws.calls, 1);
    // The screen closes, then the 401 arrives.
    controller.cancel();
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(linkWatch.calls, 0);
    Test.assertEqual(redraws.calls, 1);
    Test.assertEqual(controller.flow.state, StatsState.IDLE);
    Test.assert(!TokenStore.isPaired());
    Test.assert(Application.Storage.getValue(StatsKeys.CACHE_KEY) == null);
    cache.restore();
    session.restore();
    return true;
}

(:test)
function statsControllerAsksForTheServerEvenWithACache(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("test-token", "ana");
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    var controller = new StatsController(null, null);
    controller.start();
    Test.assertEqual(controller.flow.state, StatsState.NO_SERVER);
    Test.assert(!controller.flow.showsSummary());
    // Closing without a client does not fail.
    controller.cancel();
    cache.restore();
    session.restore();
    return true;
}
