import Toybox.Lang;

// An ApiClient for the sync tests: records POSTs with their idempotency key
// and GETs, and answers them at once with the queued responses, without
// touching the network. Like the real client it applies the 401 rule
// (clears the token) before the callback. A request without a queued
// response stays "in flight": the test answers it with onResponse, as
// Communications would.
(:test)
class FakeMatchClient extends ApiClient {

    var paths as Array<String>;
    var keys as Array<String or Null>;
    var bodies as Array<Dictionary>;

    private var _codes as Array<Number>;
    private var _bodies as Array<Dictionary or Null>;

    function initialize() {
        ApiClient.initialize("https://padel.example.com", null);
        paths = [] as Array<String>;
        keys = [] as Array<String or Null>;
        bodies = [] as Array<Dictionary>;
        _codes = [] as Array<Number>;
        _bodies = [] as Array<Dictionary or Null>;
    }

    // Queues the response to the next request.
    function respondWith(code as Number, data as Dictionary or Null) as Void {
        _codes.add(code);
        _bodies.add(data);
    }

    function postWithKey(path as String, body as Dictionary, key as String or Null, callback as Method) as Void {
        paths.add(path);
        keys.add(key);
        bodies.add(body);
        answer(callback);
    }

    function get(path as String, callback as Method) as Void {
        paths.add(path);
        answer(callback);
    }

    private function answer(callback as Method) as Void {
        if (_codes.size() == 0) {
            begin(callback);
            return;
        }
        begin(null);
        var code = _codes[0];
        var data = _bodies[0];
        _codes = _codes.slice(1, null);
        _bodies = _bodies.slice(1, null);
        callback.invoke(handleResponse(code, data));
    }
}
