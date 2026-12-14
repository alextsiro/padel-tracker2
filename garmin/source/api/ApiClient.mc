import Toybox.Communications;
import Toybox.Lang;

// The one place that talks to the Padel Tracker server. Sends JSON GET and
// POST requests to the `serverUrl` setting, adds the stored device token as
// `Authorization: Bearer <token>`, and hands the callback an ApiResult.
//
// On a 401 it forgets the account (Session.forget(): the stored token and
// the caches of that account) and calls the `onUnauthorized` handler
// (screens pass one that returns to the Link watch screen), but only while
// the stored token is still the one the request was sent with: a 401 for an
// older token (the watch was linked again meanwhile) leaves the newer link
// alone (#167).
//
// One request at a time per client: a new request replaces the callback of
// one still in flight. A screen that closes calls cancel(), so a response
// that arrives later reaches neither its callback nor the 401 handler.
// Never log the token or the request headers.
class ApiClient {

    private var _baseUrl as String;
    private var _onUnauthorized as Method or Null;
    // Hidden (not private) so test clients can hold a callback without
    // sending a request.
    hidden var _callback as Method or Null;
    // The token the request in flight was sent with (null: sent without).
    hidden var _sentToken as String or Null;

    // `baseUrl` is the normalized server URL (ServerConfig.serverUrl()).
    function initialize(baseUrl as String, onUnauthorized as Method or Null) {
        _baseUrl = baseUrl;
        _onUnauthorized = onUnauthorized;
        _callback = null;
        _sentToken = null;
    }

    function baseUrl() as String {
        return _baseUrl;
    }

    // GET `path` (for example "/api/watch/summary"). `callback` takes one
    // ApiResult.
    function get(path as String, callback as Method) as Void {
        var token = begin(callback);
        Communications.makeWebRequest(
            _baseUrl + path,
            null,
            {
                :method => Communications.HTTP_REQUEST_METHOD_GET,
                :headers => headers(token, false),
                :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
            },
            method(:onResponse)
        );
    }

    // POST `body` as JSON to `path`. `callback` takes one ApiResult.
    function post(path as String, body as Dictionary, callback as Method) as Void {
        postWithKey(path, body, null, callback);
    }

    // POST like post(), with `key` (when not null) as the Idempotency-Key
    // header, so the server records a retried request only once.
    function postWithKey(path as String, body as Dictionary, key as String or Null, callback as Method) as Void {
        var requestHeaders = keyedHeaders(begin(callback), key);
        Communications.makeWebRequest(
            _baseUrl + path,
            body as Dictionary<Object, Object>,
            {
                :method => Communications.HTTP_REQUEST_METHOD_POST,
                :headers => requestHeaders,
                :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
            },
            method(:onResponse)
        );
    }

    // The screen using this client closed: drops the callback of a request
    // still in flight and the 401 handler, which point back at the screen.
    // A later 401 still forgets the account (Session.forget()) when its
    // token is still the stored one. Requests
    // sent after this get their callback, but a 401 no longer opens a screen.
    function cancel() as Void {
        _callback = null;
        _onUnauthorized = null;
    }

    // Called by Communications when the response arrives.
    function onResponse(responseCode as Number, data as Dictionary or String or Null) as Void {
        var result = handleResponse(responseCode, data);
        var callback = _callback;
        _callback = null;
        if (callback != null) {
            callback.invoke(result);
        }
    }

    // Maps the response and applies the 401 rule. Kept apart from
    // onResponse so it can be unit-tested.
    function handleResponse(responseCode as Number, data as Object or Null) as ApiResult {
        var result = new ApiResult(responseCode, data);
        if (result.status == ApiStatus.UNAUTHORIZED) {
            forgetAccount(_sentToken);
        }
        return result;
    }

    // The 401 rule, for a request sent with `sentToken`: when that token is
    // still the stored one (or no token is stored any more), forgets the
    // account (Session.forget()) and calls the 401 handler, and returns
    // true. When the watch was linked again since, changes nothing and
    // returns false. MatchSync also applies it when GET /api/me answers
    // {"user": null}.
    function forgetAccount(sentToken as String or Null) as Boolean {
        if (!isCurrentToken(sentToken)) {
            return false;
        }
        Session.forget();
        var handler = _onUnauthorized;
        if (handler != null) {
            handler.invoke();
        }
        return true;
    }

    // True when a request sent with `sentToken` was sent for the link that
    // is stored now: the same token, or no link stored any more. A request
    // sent without a token is not for a link stored since.
    static function isCurrentToken(sentToken as String or Null) as Boolean {
        var stored = TokenStore.token();
        return stored == null || (sentToken != null && stored.equals(sentToken));
    }

    // A request is about to be sent: keeps its callback and the token it is
    // sent with, and returns that token. Hidden so test clients can use it.
    hidden function begin(callback as Method or Null) as String or Null {
        _callback = callback;
        var token = TokenStore.token();
        _sentToken = token;
        return token;
    }

    // Headers of a POST: those of headers(), plus `key` as Idempotency-Key
    // when it is not null.
    static function keyedHeaders(token as String or Null, key as String or Null) as Dictionary {
        var result = headers(token, true);
        if (key != null) {
            result.put("Idempotency-Key", key);
        }
        return result;
    }

    // Request headers: the bearer token when there is one, and the JSON
    // content type for requests with a body.
    static function headers(token as String or Null, hasBody as Boolean) as Dictionary {
        var result = {} as Dictionary;
        if (hasBody) {
            result.put("Content-Type", Communications.REQUEST_CONTENT_TYPE_JSON);
        }
        if (token != null) {
            result.put("Authorization", "Bearer " + token);
        }
        return result;
    }
}
