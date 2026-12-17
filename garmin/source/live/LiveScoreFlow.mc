import Toybox.Lang;

// The state of the live score screen (#194): load the score, keep it live,
// keep the last score (marked as not current) while requests fail, and
// stop once the match is finished, has ended (404) or the account is gone
// (401). Holds no WatchUi, storage, timer or network code so every state
// can be unit-tested; LiveScoreController does the I/O.
class LiveScoreFlow {

    var state as Number;
    // The last score read, or null before the first one.
    var score as LiveScore or Null;

    function initialize() {
        state = LiveScoreState.IDLE;
        score = null;
    }

    // Starts (or starts again) asking. Returns true when the caller should
    // now GET the score and keep asking every LiveScoreKeys.POLL_MS.
    function start(serverUrl as String or Null, paired as Boolean) as Boolean {
        if (!paired) {
            state = LiveScoreState.UNPAIRED;
            score = null;
            return false;
        }
        if (serverUrl == null) {
            state = LiveScoreState.NO_SERVER;
            return false;
        }
        // A score kept from before is not current until a new one arrives.
        state = score == null ? LiveScoreState.LOADING : LiveScoreState.OFFLINE;
        return true;
    }

    // The screen shows again after it was hidden (LiveScoreController
    // .resume()). Returns true when the caller should ask again: only while
    // the flow was still asking (loading, live or connection lost). A score
    // kept from before is not current until a new one arrives. A finished,
    // ended, unlinked or closed flow stays as it is.
    function resume() as Boolean {
        if (!isPolling()) {
            return false;
        }
        if (score != null) {
            state = LiveScoreState.OFFLINE;
        }
        return true;
    }

    // True while the screen keeps asking for the score.
    function isPolling() as Boolean {
        return state == LiveScoreState.LOADING || state == LiveScoreState.LIVE || state == LiveScoreState.OFFLINE;
    }

    // Handles the answer to GET /api/watch/live/{id}. Ignored once the
    // screen stopped asking (closed, finished, ended or unlinked).
    function onResponse(result as ApiResult) as Void {
        if (!isPolling()) {
            return;
        }
        if (result.status == ApiStatus.UNAUTHORIZED) {
            onUnlinked();
            return;
        }
        if (result.code == LiveScoreKeys.NOT_FOUND) {
            state = LiveScoreState.ENDED;
            return;
        }
        if (result.status == ApiStatus.SUCCESS) {
            var fresh = LiveScore.fromData(result.data);
            if (fresh != null) {
                score = fresh;
                state = fresh.finished ? LiveScoreState.FINISHED : LiveScoreState.LIVE;
                return;
            }
        }
        // No connection, a server error or a body the watch cannot read:
        // keep the last score, marked as not current, and keep asking.
        state = LiveScoreState.OFFLINE;
    }

    // The server URL was cleared while the screen was hidden (#210): a
    // match still being followed shows "no server" (not live, nothing
    // asked), keeping its last score for start(). A finished, ended,
    // unlinked or closed flow stays as it is.
    function onNoServer() as Void {
        if (isPolling()) {
            state = LiveScoreState.NO_SERVER;
        }
    }

    // The account is gone (a 401 forgot it, or the watch was unlinked): stop
    // asking and show nothing of that account.
    function onUnlinked() as Void {
        if (state == LiveScoreState.CLOSED) {
            return;
        }
        state = LiveScoreState.UNPAIRED;
        score = null;
    }

    // The screen closed: nothing more is asked and later answers are
    // ignored.
    function close() as Void {
        state = LiveScoreState.CLOSED;
    }
}
