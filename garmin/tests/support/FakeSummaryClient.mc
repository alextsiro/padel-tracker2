import Toybox.Lang;

// An ApiClient for the stats tests: records GETs and answers them at once
// with the queued response, without touching the network. Like the real
// client it applies the 401 rule (clears the token) before the callback.
(:test)
class FakeSummaryClient extends ApiClient {

    var paths as Array<String>;

    private var _response as Array<Object or Null>;
    private var _code as Number;

    function initialize() {
        ApiClient.initialize("https://padel.example.com", null);
        paths = [] as Array<String>;
        _code = 0;
        _response = [] as Array<Object or Null>;
    }

    // Sets the response to the following requests.
    function respondWith(code as Number, data as Dictionary or Null) as Void {
        _code = code;
        _response = [data] as Array<Object or Null>;
    }

    function get(path as String, callback as Method) as Void {
        paths.add(path);
        var request = begin(null);
        if (_response.size() > 0) {
            callback.invoke(handleResponse(_code, _response[0], request.sentToken));
        }
    }
}
