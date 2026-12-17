import Toybox.Lang;

// Asks GET /api/watch/live (#190) for the main menu's Live match entry
// (#193) and keeps the newest live match the linked user plays in. The
// entry goes away when the list is empty, the request fails, the answer is
// a 401 (the ApiClient then forgets the account) or the watch is unlinked.
//
// Follows the rule of the menu's background sync (#172, #177): cancel() is
// called when a menu entry is selected, before its screen opens, and again
// in MainMenu.onHide(); it drops the request's callback (ApiClient.cancel()),
// so a late answer or 401 cannot change another screen. Holds no WatchUi
// code.
class LiveMatchLoader {

    private var _client as ApiClient or Null;
    private var _onChange as Method or Null;
    // The token the request was sent with: an answer for another link is
    // not kept.
    private var _token as String or Null;
    private var _entry as LiveMatchEntry or Null;

    function initialize() {
        _client = null;
        _onChange = null;
        _token = null;
        _entry = null;
    }

    // Cancels a request still in flight, then asks for the live matches
    // through `client` (null when no server is set) while the watch is
    // linked. Otherwise forgets the entry. `onChange` (the menu's refresh)
    // is called once the answer was handled. Returns true when a request was
    // sent. The entry shown so far is kept until the answer arrives.
    function start(client as ApiClient or Null, onChange as Method or Null) as Boolean {
        cancel();
        var token = TokenStore.token();
        if (client == null || token == null) {
            _entry = null;
            return false;
        }
        _client = client;
        _onChange = onChange;
        _token = token;
        client.get(LiveListKeys.PATH, method(:onLiveResponse));
        return true;
    }

    // True while a request waits for its answer.
    function isLoading() as Boolean {
        return _client != null;
    }

    // Stops the request, if any: its answer changes nothing and nothing is
    // called back. Calling it again, or with no request, does nothing.
    function cancel() as Void {
        var client = _client;
        _client = null;
        _onChange = null;
        if (client != null) {
            client.cancel();
        }
    }

    // The newest live match to show, or null. Always null while the watch
    // is not linked.
    function entry() as LiveMatchEntry or Null {
        if (!TokenStore.isPaired()) {
            return null;
        }
        return _entry;
    }

    function onLiveResponse(result as ApiResult) as Void {
        // The request holds this loader; drop what it points to.
        _client = null;
        var onChange = _onChange;
        _onChange = null;
        _entry = null;
        var token = _token;
        var current = TokenStore.token();
        if (result.status == ApiStatus.SUCCESS && token != null && current != null && current.equals(token)) {
            var list = LiveMatchList.fromData(result.data);
            if (list != null) {
                _entry = list.newest();
            }
        }
        if (onChange != null) {
            onChange.invoke();
        }
    }
}
