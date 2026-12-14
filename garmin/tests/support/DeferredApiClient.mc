import Toybox.Lang;

// An ApiClient for tests that holds the callback of a GET without sending
// it, like a request still in flight. The test then answers it by calling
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
        _callback = callback;
    }
}
