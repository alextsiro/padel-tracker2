import Toybox.Lang;

// Fetches the linked user's id with GET /api/me (which accepts the device
// token) and stores it with TokenStore.saveUserId(), so a match can send
// "me" as {"userId": id} rather than by name. Used once the watch is linked
// and, when the id is still missing, before matches are sent. Holds no
// WatchUi code.
class AccountIdLoader {

    private var _client as ApiClient or Null;
    private var _onDone as Method or Null;
    // The token the request was sent with: an answer that arrives after the
    // watch was linked to another account is not stored.
    private var _token as String or Null;

    // `client` is null when no server is configured. `onDone` (or null) is
    // called with the ApiResult once the answer arrived and was handled.
    function initialize(client as ApiClient or Null, onDone as Method or Null) {
        _client = client;
        _onDone = onDone;
        _token = null;
    }

    // Asks for the id while the watch is linked. Returns true when a
    // request was sent.
    function start() as Boolean {
        var client = _client;
        var token = TokenStore.token();
        if (client == null || token == null) {
            return false;
        }
        _token = token;
        client.get(AccountPaths.ME, method(:onMeResponse));
        return true;
    }

    function onMeResponse(result as ApiResult) as Void {
        // The request holds this loader; drop what it points to.
        _client = null;
        var id = userIdFrom(result);
        var token = _token;
        var current = TokenStore.token();
        if (id != null && token != null && current != null && current.equals(token)) {
            TokenStore.saveUserId(id);
        }
        var onDone = _onDone;
        _onDone = null;
        if (onDone != null) {
            onDone.invoke(result);
        }
    }

    // `user.userId` of a successful GET /api/me, or null (no user, a failed
    // request or a body that cannot be read).
    static function userIdFrom(result as ApiResult) as Number or Null {
        var data = result.data;
        if (result.status != ApiStatus.SUCCESS || data == null) {
            return null;
        }
        var user = data.get("user") as Object or Null;
        if (!(user instanceof Dictionary)) {
            return null;
        }
        var id = (user as Dictionary).get("userId") as Object or Null;
        if (id instanceof Number) {
            return id as Number;
        }
        return null;
    }
}
