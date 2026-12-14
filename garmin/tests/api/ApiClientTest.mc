import Toybox.Communications;
import Toybox.Lang;
import Toybox.Test;

(:test)
function apiClientSendsTheBearerTokenWhenPaired(logger as Test.Logger) as Boolean {
    var headers = ApiClient.headers("abc", false);
    Test.assert("Bearer abc".equals(headers.get("Authorization") as String));
    Test.assert(!headers.hasKey("Content-Type"));
    return true;
}

(:test)
function apiClientSendsNoAuthorizationWithoutAToken(logger as Test.Logger) as Boolean {
    var headers = ApiClient.headers(null, true);
    Test.assert(!headers.hasKey("Authorization"));
    Test.assertEqual(headers.get("Content-Type") as Number, Communications.REQUEST_CONTENT_TYPE_JSON);
    return true;
}

(:test)
function apiClientClearsTheTokenOn401(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    var cache = new StoredSummaryCache();
    var sync = new StoredSyncData();
    sync.clear();
    TokenStore.save("test-token", "ana");
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    PlayerCache.save([new WatchPlayer(2, "Bea")] as Array<WatchPlayer>, "ana");
    MatchQueue.put(SyncFixtures.entry("k1"));
    var counter = new CallCounter();
    var client = new ApiClient("https://padel.example.com", counter.method(:onCall));
    var result = client.handleResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(result.status, ApiStatus.UNAUTHORIZED);
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(counter.calls, 1);
    // The caches of the account go with the token (Session.forget())...
    Test.assert(SummaryCache.load("ana") == null);
    Test.assertEqual(PlayerCache.load("ana").size(), 0);
    // ...but the unsent matches are kept.
    Test.assertEqual(MatchQueue.count(), 1);
    sync.restore();
    cache.restore();
    saved.restore();
    return true;
}

(:test)
function apiClientKeepsTheTokenOnOtherResponses(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    TokenStore.save("test-token", "ana");
    var counter = new CallCounter();
    var client = new ApiClient("https://padel.example.com", counter.method(:onCall));
    Test.assertEqual(client.handleResponse(200, {}).status, ApiStatus.SUCCESS);
    Test.assertEqual(client.handleResponse(500, null).status, ApiStatus.SERVER_ERROR);
    Test.assertEqual(client.handleResponse(-104, null).status, ApiStatus.NO_CONNECTION);
    Test.assert(TokenStore.isPaired());
    Test.assertEqual(counter.calls, 0);
    saved.restore();
    return true;
}

(:test)
function apiClientAppliesThe401RuleWithoutCallbackOrHandler(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    var client = new ApiClient("https://padel.example.com", null);
    Test.assert("https://padel.example.com".equals(client.baseUrl()));
    // Without a handler a 401 still clears the token and does not fail.
    TokenStore.save("test-token", "ana");
    client.onResponse(401, null);
    Test.assert(!TokenStore.isPaired());
    saved.restore();
    return true;
}

(:test)
function apiClientPassesTheResponseToTheCallback(logger as Test.Logger) as Boolean {
    var handler = new CallCounter();
    var results = new ResultCounter();
    var client = new DeferredApiClient(handler.method(:onCall));
    client.get(StatsKeys.SUMMARY_PATH, results.method(:onResult));
    client.onResponse(200, {});
    Test.assertEqual(results.calls, 1);
    // The callback is used once.
    client.onResponse(200, {});
    Test.assertEqual(results.calls, 1);
    Test.assertEqual(handler.calls, 0);
    return true;
}

(:test)
function apiClientIgnoresALate401AfterCancel(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("test-token", "ana");
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "ana");
    var handler = new CallCounter();
    var results = new ResultCounter();
    var client = new DeferredApiClient(handler.method(:onCall));
    client.get(StatsKeys.SUMMARY_PATH, results.method(:onResult));
    client.cancel();
    client.onResponse(401, {"error" => "Unauthorized"});
    // Neither the callback nor the 401 handler runs...
    Test.assertEqual(results.calls, 0);
    Test.assertEqual(handler.calls, 0);
    // ...but the token and the cached summary are still cleared.
    Test.assert(!TokenStore.isPaired());
    Test.assert(SummaryCache.load("ana") == null);
    cache.restore();
    saved.restore();
    return true;
}
