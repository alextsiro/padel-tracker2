import Toybox.Lang;

// How the live score screen (#194) leaves on a 401 (#210): first `close`
// (LiveScoreView.close(), which cancels the controller: its timer, the
// request's callback and the client's 401 handler), then `pop` (which
// removes the screen). Closing first always breaks the view-controller
// cycle, even on a firmware that would run `onHide` inside `popView`.
// Holds no WatchUi code: LiveScoreScreen passes the real pop.
class LiveScoreExit {

    private var _close as Method;
    private var _pop as Method;

    // `close` and `pop` take no arguments.
    function initialize(close as Method, pop as Method) {
        _close = close;
        _pop = pop;
    }

    // The ApiClient's 401 handler, called after it forgot the account.
    function onUnauthorized() as Void {
        _close.invoke();
        _pop.invoke();
    }
}
