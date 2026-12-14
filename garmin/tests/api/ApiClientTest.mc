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
    TokenStore.save("test-token", "ana");
    var counter = new CallCounter();
    var client = new ApiClient("https://padel.example.com", counter.method(:onCall));
    var result = client.handleResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(result.status, ApiStatus.UNAUTHORIZED);
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(counter.calls, 1);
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
