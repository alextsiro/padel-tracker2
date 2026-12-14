import Toybox.Lang;

// An ApiClient for tests: records POSTs and answers them at once with the
// queued responses, without touching the network.
(:test)
class FakeApiClient extends ApiClient {

    var paths as Array<String>;
    var lastBody as Dictionary or Null;

    private var _responses as Array<ApiResult>;

    function initialize() {
        ApiClient.initialize("https://padel.example.com", null);
        paths = [] as Array<String>;
        lastBody = null;
        _responses = [] as Array<ApiResult>;
    }

    // Queues the response to the next request.
    function respondWith(code as Number, data as Dictionary or Null) as Void {
        _responses.add(new ApiResult(code, data));
    }

    function post(path as String, body as Dictionary, callback as Method) as Void {
        paths.add(path);
        lastBody = body;
        if (_responses.size() > 0) {
            var response = _responses[0];
            _responses = _responses.slice(1, null);
            callback.invoke(response);
        }
    }
}
