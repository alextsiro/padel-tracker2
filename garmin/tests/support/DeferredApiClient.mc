import Toybox.Lang;

// An ApiClient for tests that holds the callback of a GET or a POST without
// sending it, like a request still in flight. The test then answers the last
// request by calling onResponse, or an earlier one through `requests`, as
// Communications would.
// `requests` and each request point at each other; fine for a test client.
(:test)
class DeferredApiClient extends ApiClient {

    var paths as Array<String>;
    // The requests sent, oldest first.
    var requests as Array<ApiRequest>;
    // The bodies of the POSTs sent, oldest first.
    var bodies as Array<Dictionary>;

    function initialize(onUnauthorized as Method or Null) {
        ApiClient.initialize("https://padel.example.com", onUnauthorized);
        paths = [] as Array<String>;
        requests = [] as Array<ApiRequest>;
        bodies = [] as Array<Dictionary>;
    }

    function get(path as String, callback as Method) as Void {
        paths.add(path);
        requests.add(begin(callback));
    }

    // Sends a request whose answer has no callback.
    function send(path as String) as Void {
        paths.add(path);
        requests.add(begin(null));
    }

    // Answers the last request sent.
    function onResponse(responseCode as Number, data as Dictionary or String or Null) as Void {
        requests[requests.size() - 1].onResponse(responseCode, data);
    }

    function postWithKey(path as String, body as Dictionary, key as String or Null, callback as Method) as Void {
        bodies.add(body);
        get(path, callback);
    }
}
