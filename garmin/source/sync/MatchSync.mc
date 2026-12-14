import Toybox.Lang;

// Sends the queued matches to POST /api/matches one after the other, each
// with its idempotency key, and updates MatchQueue:
// - saved (201, or 200 when the server already had the key from an earlier
//   try whose answer was lost): the match leaves the queue;
// - refused (a 4xx other than 401, 408 and 429): it is marked refused with
//   the server's error and kept for correction or discard; the next match
//   is sent;
// - no connection, a server error, 401, or no linked account: it stays
//   queued and the run stops, to be retried on the next app start or from
//   "Sync (n)";
// - it belongs to another account (QueuedMatch.isOtherAccount): it is not
//   sent and stays under "Sync (n)" for discard; the next match is sent.
// "Me" is sent by user id. When the id of the linked account is not stored
// yet (a watch linked before #156, or GET /api/me failed after linking), the
// run asks GET /api/me first (AccountIdLoader); without an id it stops and
// the matches wait. When GET /api/me answers {"user": null} (the server no
// longer accepts the token), the account is forgotten as on a 401 and the
// run ends unlinked (#167). A match with no account is bound to the linked
// one before it is sent.
// Holds no WatchUi code; a view draws `state` and `outcome()` and is told to
// redraw through `onChange`.
class MatchSync {

    // A SyncState value.
    var state as Number;
    // Matches saved, and refused, in this run.
    var saved as Number;
    var refused as Number;
    // Matches of another account skipped in this run.
    var otherAccount as Number;
    // The server's error for the last refused match.
    var lastError as String or Null;

    private var _client as ApiClient or Null;
    private var _onChange as Method or Null;
    // Keys still to send in this run, and the one in flight.
    private var _keys as Array<String>;
    private var _current as String or Null;
    private var _waiting as Boolean;
    private var _unlinked as Boolean;
    private var _cancelled as Boolean;
    // GET /api/me was asked in this run (once per run), and is in flight.
    private var _askedAccount as Boolean;
    private var _loadingAccount as Boolean;
    // The token GET /api/me was asked with.
    private var _accountToken as String or Null;

    // `client` is null when no server is configured. `onChange` is called
    // with no arguments after every change of state.
    function initialize(client as ApiClient or Null, onChange as Method or Null) {
        _client = client;
        _onChange = onChange;
        state = SyncState.IDLE;
        saved = 0;
        refused = 0;
        otherAccount = 0;
        lastError = null;
        _keys = [] as Array<String>;
        _current = null;
        _waiting = false;
        _unlinked = false;
        _cancelled = false;
        _askedAccount = false;
        _loadingAccount = false;
        _accountToken = null;
    }

    // Sends every match that is waiting (refused ones are skipped).
    function start() as Void {
        saved = 0;
        refused = 0;
        otherAccount = 0;
        lastError = null;
        _waiting = false;
        _unlinked = false;
        _cancelled = false;
        _askedAccount = false;
        _loadingAccount = false;
        _keys = MatchQueue.pendingKeys();
        state = SyncState.SENDING;
        notify();
        sendNext();
    }

    // What the finished run achieved (a SyncState.OUTCOME_* value).
    function outcome() as Number {
        if (refused > 0) {
            return SyncState.OUTCOME_REFUSED;
        }
        if (_unlinked) {
            return SyncState.OUTCOME_UNLINKED;
        }
        if (_waiting) {
            return SyncState.OUTCOME_WAITING;
        }
        if (otherAccount > 0) {
            return SyncState.OUTCOME_OTHER_ACCOUNT;
        }
        return saved > 0 ? SyncState.OUTCOME_SAVED : SyncState.OUTCOME_NOTHING;
    }

    // Called by the ApiClient with the answer for the match in flight.
    function onSubmitResponse(result as ApiResult) as Void {
        var key = _current;
        _current = null;
        if (key == null) {
            return;
        }
        if (result.status == ApiStatus.SUCCESS) {
            MatchQueue.remove(key);
            saved += 1;
        } else if (isRefusal(result.code)) {
            var message = result.stringField("error");
            MatchQueue.refuse(key, message);
            refused += 1;
            lastError = message;
        } else {
            stopOnFailure(result);
        }
        sendNext();
    }

    // Called by the AccountIdLoader once GET /api/me answered. With the id
    // stored, sending goes on. {"user": null} means the server no longer
    // accepts the token: the 401 rule is applied (ApiClient.forgetAccount():
    // the account is forgotten and Link watch opens, unless the watch was
    // linked again meanwhile) and the run ends. Otherwise the run stops and
    // the matches wait.
    function onAccountResponse(result as ApiResult) as Void {
        if (!_loadingAccount) {
            return;
        }
        _loadingAccount = false;
        if (TokenStore.userId() == null) {
            var client = _client;
            if (isNoUser(result) && client != null && client.forgetAccount(_accountToken)) {
                // As stopOnFailure() for a 401.
                _onChange = null;
                _unlinked = true;
            }
            stopOnFailure(result);
        }
        sendNext();
    }

    // True for a successful GET /api/me whose body says there is no user:
    // {"user": null}.
    static function isNoUser(result as ApiResult) as Boolean {
        var data = result.data;
        if (result.status != ApiStatus.SUCCESS || data == null) {
            return false;
        }
        var body = data as Dictionary;
        if (!body.hasKey("user")) {
            return false;
        }
        var user = body.get("user") as Object or Null;
        return user == null;
    }

    // The screen closes: drop the `onChange` callback, which points back at
    // the view (Monkey C counts references and cannot free cycles), cancel
    // the request in flight (so a late 401 does not open Link watch over
    // another screen) and send nothing more. A match whose answer is dropped
    // stays queued and is sent again later with the same key, so the server
    // still records it once.
    function cancel() as Void {
        _onChange = null;
        _cancelled = true;
        _keys = [] as Array<String>;
        var client = _client;
        if (client != null) {
            client.cancel();
        }
    }

    // True for an answer that sending the same match again cannot fix.
    static function isRefusal(code as Number) as Boolean {
        return code >= 400 && code < 500 && code != 401 && code != 408 && code != 429;
    }

    // A request failed in a way a retry later may fix: keep the matches and
    // end the run. On a 401 the ApiClient has cleared the token and replaced
    // the screen with Link watch: drop the view. A 401 for an older token
    // (the watch was linked again meanwhile) left the new link alone: the
    // matches only wait.
    private function stopOnFailure(result as ApiResult) as Void {
        if (result.status == ApiStatus.UNAUTHORIZED && !TokenStore.isPaired()) {
            _onChange = null;
            _unlinked = true;
        }
        _waiting = true;
        _keys = [] as Array<String>;
    }

    private function sendNext() as Void {
        while (!_cancelled && _keys.size() > 0) {
            var key = _keys[0];
            var entry = MatchQueue.find(key);
            if (entry == null || entry.isRefused()) {
                _keys = _keys.slice(1, null);
                continue;
            }
            var client = _client;
            var username = TokenStore.username();
            if (client == null || username == null) {
                _waiting = true;
                _unlinked = username == null;
                _keys = [] as Array<String>;
                break;
            }
            var userId = TokenStore.userId();
            if (userId == null) {
                if (_askedAccount) {
                    _waiting = true;
                    _keys = [] as Array<String>;
                    break;
                }
                // Ask for the id, then come back to this match.
                _askedAccount = true;
                _loadingAccount = true;
                _accountToken = TokenStore.token();
                if (new AccountIdLoader(client, method(:onAccountResponse)).start()) {
                    return;
                }
                // No token: the watch is not linked.
                _loadingAccount = false;
                _waiting = true;
                _unlinked = true;
                _keys = [] as Array<String>;
                break;
            }
            _keys = _keys.slice(1, null);
            if (entry.isOtherAccount(userId, username)) {
                otherAccount += 1;
                continue;
            }
            if (entry.bindTo(userId, username)) {
                // Bound before sending, so a lost answer cannot let it go
                // out later as another account.
                MatchQueue.put(entry);
            }
            var body = MatchPayload.build(entry, userId);
            if (body == null) {
                // A player is missing: only a correction can fix it.
                MatchQueue.refuse(key, null);
                refused += 1;
                continue;
            }
            _current = key;
            client.postWithKey(SyncKeys.MATCHES_PATH, body, key, method(:onSubmitResponse));
            return;
        }
        if (_current == null && !_loadingAccount) {
            state = SyncState.DONE;
            notify();
        }
    }

    private function notify() as Void {
        var onChange = _onChange;
        if (onChange != null) {
            onChange.invoke();
        }
    }
}
