import Toybox.Lang;

// An ApiClient for tests that holds the callback of a GET or a POST without
// sending it, like a request still in flight. The test then answers it by calling
// onResponse, as Communications would.
(:test)
class DeferredApiClient extends ApiClient {

    var paths as Array<String>;

    function initialize(onUnauthorized as Method or Null) {
        ApiClient.initialize("https://padel.example.com", onUnauthorized);
        paths = [] as Array<String>;
    }

    function get(path as String, callback as Method) as Void {
        paths.add(path);
        begin(callback);
    }

    // Sends a request whose answer has no callback.
    function send(path as String) as Void {
        paths.add(path);
        begin(null);
    }

    function postWithKey(path as String, body as Dictionary, key as String or Null, callback as Method) as Void {
        get(path, callback);
    }
}
