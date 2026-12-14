import Toybox.Lang;

// The main menu's background sync: sends the queued matches while the menu
// shows, and is cancelled when the menu is left (a match screen or any other
// screen opens over it). Cancelling drops the request's callback and its
// 401 handler (MatchSync.cancel()), so a late 401 can no longer open Link
// watch over a match being played; the ApiClient still forgets the account
// then, as for every 401 whose token is still the stored one. A match whose answer is dropped stays queued and
// is sent again later with the same key. Holds no WatchUi code.
class BackgroundSync {

    private var _sync as MatchSync or Null;
    private var _onChange as Method or Null;

    function initialize() {
        _sync = null;
        _onChange = null;
    }

    // Cancels a run still going, then sends the queued matches through
    // `client` (null when no server is set) when some are waiting.
    // `onChange` (the menu's refresh) is called as the queue changes.
    // Returns true when a run started.
    function start(client as ApiClient or Null, onChange as Method or Null) as Boolean {
        cancel();
        if (MatchQueue.pendingKeys().size() == 0) {
            return false;
        }
        _onChange = onChange;
        var sync = new MatchSync(client, method(:onSyncChange));
        _sync = sync;
        sync.start();
        return true;
    }

    // True while a run is sending.
    function isRunning() as Boolean {
        var sync = _sync;
        return sync != null && sync.state == SyncState.SENDING;
    }

    // Stops the run, if any: nothing more is sent and nothing is called back.
    function cancel() as Void {
        var sync = _sync;
        _sync = null;
        _onChange = null;
        if (sync != null) {
            sync.cancel();
        }
    }

    // MatchSync changed: tell the menu, and let go of a finished run.
    function onSyncChange() as Void {
        var onChange = _onChange;
        var sync = _sync;
        if (sync != null && sync.state == SyncState.DONE) {
            _sync = null;
            _onChange = null;
        }
        if (onChange != null) {
            onChange.invoke();
        }
    }
}
