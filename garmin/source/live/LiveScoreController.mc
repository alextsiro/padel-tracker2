import Toybox.Lang;
import Toybox.Timer;

// Drives a LiveScoreFlow (#194): asks GET /api/watch/live/{id} when the
// screen opens and then every LiveScoreKeys.POLL_MS on one repeating timer.
// At most one request is in flight: a tick that comes while one is waiting
// sends nothing, so a slow answer never stacks requests. The timer is
// dropped once the flow stops asking (finished, ended, unlinked) and when
// the screen closes (cancel()), which also drops the request's callback.
//
// Per-request token rule (#169, #170): the ApiClient forgets the account
// only for a 401 to the token that is still stored, and calls its 401
// handler (the screen's, which returns to the main menu). This controller
// also drops any answer to a request sent with another token than the one
// stored now (the watch was linked again meanwhile); the next tick asks
// with the stored one. Holds no WatchUi code; the view only draws `flow`
// and is told to redraw through `onChange`.
class LiveScoreController {

    var flow as LiveScoreFlow;

    private var _client as ApiClient or Null;
    private var _path as String;
    private var _onChange as Method or Null;
    private var _timer as Timer.Timer or Null;
    private var _inFlight as Boolean;
    // The token the request in flight was sent with.
    private var _sentToken as String or Null;
    // The token stored when the screen started asking: the account whose
    // live match this is.
    private var _linkToken as String or Null;

    // `client` is null when no server is configured. `matchId` is the live
    // match to show. `onChange` is called with no arguments after every
    // state change.
    function initialize(client as ApiClient or Null, matchId as Number, onChange as Method or Null) {
        flow = new LiveScoreFlow();
        _client = client;
        _path = LiveScoreKeys.PATH_PREFIX + matchId.toString();
        _onChange = onChange;
        _timer = null;
        _inFlight = false;
        _sentToken = null;
        _linkToken = null;
    }

    // The path asked, "/api/watch/live/{id}".
    function path() as String {
        return _path;
    }

    // Starts asking: one request now and the poll timer.
    function start() as Void {
        var client = _client;
        if (flow.start(client == null ? null : client.baseUrl(), TokenStore.isPaired())) {
            _linkToken = TokenStore.token();
            startTimer();
            request();
        } else {
            releaseTimer();
        }
        notify();
    }

    // True while a request waits for its answer.
    function isRequesting() as Boolean {
        return _inFlight;
    }

    // True while the poll timer runs.
    function isPolling() as Boolean {
        return _timer != null;
    }

    // Timer callback: asks again unless a request is still in flight or the
    // flow has stopped asking. A tick that was already due when the timer
    // was stopped (pause(), cancel()) sends nothing.
    function poll() as Void {
        if (_timer == null) {
            return;
        }
        if (!flow.isPolling()) {
            releaseTimer();
            return;
        }
        request();
    }

    function onScoreResponse(result as ApiResult) as Void {
        _inFlight = false;
        var sent = _sentToken;
        _sentToken = null;
        var current = TokenStore.token();
        if (current == null) {
            // A 401 forgot the account (the ApiClient has already returned
            // to the main menu), or the watch was unlinked.
            flow.onUnlinked();
        } else if (sent != null && current.equals(sent)) {
            flow.onResponse(result);
        } else {
            // An answer for an older link: dropped.
            return;
        }
        if (flow.state == LiveScoreState.UNPAIRED) {
            // The screen is going away: stop like cancel(), keeping the
            // state.
            stop();
            return;
        }
        if (!flow.isPolling()) {
            releaseTimer();
        }
        notify();
    }

    // The screen is hidden (another screen covers it): stops the timer and
    // drops the request's callback (ApiClient.cancel(), which also drops the
    // 401 handler), keeping the flow and its last score for resume().
    function pause() as Void {
        releaseTimer();
        _inFlight = false;
        _sentToken = null;
        var client = _client;
        if (client != null) {
            client.cancel();
        }
    }

    // The screen shows again after pause(). `client` replaces the one
    // cancelled by pause() (a cancelled client has no 401 handler any
    // more). Asks again, keeping the last score marked as not current, only
    // while the flow was still asking; a finished or ended match is not
    // asked again. Returns false when the account the screen started for is
    // gone (a 401 arrived while hidden, or the watch was unlinked or linked
    // again): the flow is then unlinked and stopped, and the screen should
    // return to the main menu.
    //
    // `client` is null when the server URL was cleared while hidden: a
    // match still being followed then shows "no server" instead of keeping
    // its LIVE state with nothing asking (#210). A screen showing "no
    // server" starts again like start() once a client is passed.
    function resume(client as ApiClient or Null) as Boolean {
        if (flow.state == LiveScoreState.CLOSED) {
            return true;
        }
        var linked = _linkToken;
        if (linked != null) {
            var token = TokenStore.token();
            if (token == null || !token.equals(linked)) {
                flow.onUnlinked();
                stop();
                return false;
            }
        }
        _client = client;
        if (flow.state == LiveScoreState.NO_SERVER) {
            start();
            return true;
        }
        if (client == null) {
            flow.onNoServer();
        } else if (flow.resume()) {
            startTimer();
            request();
        }
        notify();
        return true;
    }

    // The screen closes (back, or a 401 returned to the main menu): stops
    // the timer and drops the `onChange` callback and the request's
    // callback, so nothing more is sent or drawn and a late 401 opens no
    // screen. Monkey C counts references and cannot free cycles; the view
    // (through `onChange`) and the timer (through `poll`) point back here.
    // Calling it again does nothing more.
    function cancel() as Void {
        stop();
        flow.close();
    }

    private function stop() as Void {
        releaseTimer();
        _onChange = null;
        _inFlight = false;
        _sentToken = null;
        var client = _client;
        if (client != null) {
            client.cancel();
        }
    }

    private function request() as Void {
        var client = _client;
        if (client == null || _inFlight) {
            return;
        }
        _inFlight = true;
        _sentToken = TokenStore.token();
        client.get(_path, method(:onScoreResponse));
    }

    private function startTimer() as Void {
        if (_timer != null) {
            return;
        }
        var timer = new Timer.Timer();
        _timer = timer;
        timer.start(method(:poll), LiveScoreKeys.POLL_MS, true);
    }

    private function releaseTimer() as Void {
        var timer = _timer;
        _timer = null;
        if (timer != null) {
            timer.stop();
        }
    }

    private function notify() as Void {
        var onChange = _onChange;
        if (onChange != null) {
            onChange.invoke();
        }
    }
}
