import Toybox.Communications;
import Toybox.Lang;

// The one place that talks to the Padel Tracker server. Sends JSON GET and
// POST requests to the `serverUrl` setting, adds the stored device token as
// `Authorization: Bearer <token>`, and hands the callback an ApiResult.
//
// On a 401 it clears the stored token, the cached stats summary and the
// cached player list of that account, and calls the `onUnauthorized` handler (screens pass one that
// returns to the Link watch screen).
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

    // `baseUrl` is the normalized server URL (ServerConfig.serverUrl()).
    function initialize(baseUrl as String, onUnauthorized as Method or Null) {
        _baseUrl = baseUrl;
        _onUnauthorized = onUnauthorized;
        _callback = null;
    }

    function baseUrl() as String {
        return _baseUrl;
    }

    // GET `path` (for example "/api/watch/summary"). `callback` takes one
    // ApiResult.
    function get(path as String, callback as Method) as Void {
        _callback = callback;
        Communications.makeWebRequest(
            _baseUrl + path,
            null,
            {
                :method => Communications.HTTP_REQUEST_METHOD_GET,
                :headers => headers(TokenStore.token(), false),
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
        _callback = callback;
        var requestHeaders = keyedHeaders(TokenStore.token(), key);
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
    // A later 401 still clears the token and the cached summary. Requests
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
            TokenStore.clear();
            SummaryCache.clear();
            PlayerCache.clear();
            var handler = _onUnauthorized;
            if (handler != null) {
                handler.invoke();
            }
        }
        return result;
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
