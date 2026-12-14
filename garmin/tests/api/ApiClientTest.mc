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
    var client = new DeferredApiClient(counter.method(:onCall));
    client.send(StatsKeys.SUMMARY_PATH);
    var result = client.handleResponse(401, {"error" => "Unauthorized"}, "test-token");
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
    Test.assertEqual(client.handleResponse(200, {}, "test-token").status, ApiStatus.SUCCESS);
    Test.assertEqual(client.handleResponse(500, null, "test-token").status, ApiStatus.SERVER_ERROR);
    Test.assertEqual(client.handleResponse(-104, null, "test-token").status, ApiStatus.NO_CONNECTION);
    Test.assert(TokenStore.isPaired());
    Test.assertEqual(counter.calls, 0);
    saved.restore();
    return true;
}

(:test)
function apiClientAppliesThe401RuleWithoutCallbackOrHandler(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    var client = new DeferredApiClient(null);
    Test.assert("https://padel.example.com".equals(client.baseUrl()));
    // Without a handler a 401 still clears the token and does not fail.
    TokenStore.save("test-token", "ana");
    client.send(StatsKeys.SUMMARY_PATH);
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

(:test)
function apiClientKeepsANewerLinkOnA401ForAnOldToken(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("old-token", "ana");
    var handler = new CallCounter();
    var results = new ResultCounter();
    var client = new DeferredApiClient(handler.method(:onCall));
    client.get(StatsKeys.SUMMARY_PATH, results.method(:onResult));
    // The watch is unlinked and linked to bob before the answer arrives.
    TokenStore.save("new-token", "bob");
    TokenStore.saveUserId(5);
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "bob");
    client.onResponse(401, {"error" => "Unauthorized"});
    // The callback hears the 401, but bob's link and cache stay and Link
    // watch is not opened.
    Test.assertEqual(results.calls, 1);
    Test.assertEqual(handler.calls, 0);
    Test.assert("new-token".equals(TokenStore.token() as String));
    Test.assert("bob".equals(TokenStore.username() as String));
    var id = TokenStore.userId();
    Test.assert(id != null);
    Test.assertEqual(id as Number, 5);
    Test.assert(SummaryCache.load("bob") != null);
    cache.restore();
    saved.restore();
    return true;
}

(:test)
function apiClientKeepsALinkMadeAfterARequestWithoutToken(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    TokenStore.clear();
    var handler = new CallCounter();
    var client = new DeferredApiClient(handler.method(:onCall));
    client.send(StatsKeys.SUMMARY_PATH);
    // Linked while the unauthenticated request was in flight.
    TokenStore.save("new-token", "bob");
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assert(TokenStore.isPaired());
    Test.assertEqual(handler.calls, 0);
    // A 401 that arrives while nothing is linked still opens Link watch.
    TokenStore.clear();
    client.send(StatsKeys.SUMMARY_PATH);
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(handler.calls, 1);
    saved.restore();
    return true;
}

(:test)
function apiClientComparesTheSentTokenWithTheStoredOne(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    TokenStore.save("test-token", "ana");
    Test.assert(ApiClient.isCurrentToken("test-token"));
    Test.assert(!ApiClient.isCurrentToken("old-token"));
    Test.assert(!ApiClient.isCurrentToken(null));
    TokenStore.clear();
    Test.assert(ApiClient.isCurrentToken("old-token"));
    Test.assert(ApiClient.isCurrentToken(null));
    saved.restore();
    return true;
}

(:test)
function apiClientChecksA401AgainstTheTokenOfItsOwnRequest(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    var cache = new StoredSummaryCache();
    TokenStore.save("old-token", "ana");
    var handler = new CallCounter();
    var first = new ResultCounter();
    var second = new ResultCounter();
    var client = new DeferredApiClient(handler.method(:onCall));
    client.get(StatsKeys.SUMMARY_PATH, first.method(:onResult));
    // Relinked as bob; the same client sends again before ana's answer.
    TokenStore.save("new-token", "bob");
    TokenStore.saveUserId(5);
    var summary = SummaryFixtures.summary();
    summary.savedAt = 1000;
    SummaryCache.save(summary, "bob");
    client.get(StatsKeys.SUMMARY_PATH, second.method(:onResult));
    Test.assertEqual(client.requests.size(), 2);
    Test.assert("old-token".equals(client.requests[0].sentToken as String));
    Test.assert("new-token".equals(client.requests[1].sentToken as String));
    // The late 401 for the first request is checked against old-token, so
    // bob's link and cache stay and Link watch is not opened.
    client.requests[0].onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(handler.calls, 0);
    Test.assert("new-token".equals(TokenStore.token() as String));
    Test.assert("bob".equals(TokenStore.username() as String));
    var id = TokenStore.userId();
    Test.assert(id != null);
    Test.assertEqual(id as Number, 5);
    Test.assert(SummaryCache.load("bob") != null);
    // The second request replaced the first one's callback.
    Test.assertEqual(first.calls, 0);
    Test.assertEqual(second.calls, 0);
    // A 401 for the second request (sent with new-token) still forgets bob.
    client.requests[1].onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(second.calls, 1);
    Test.assertEqual(handler.calls, 1);
    Test.assert(!TokenStore.isPaired());
    Test.assert(SummaryCache.load("bob") == null);
    Test.assertEqual(first.calls, 0);
    cache.restore();
    saved.restore();
    return true;
}
