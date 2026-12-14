import Toybox.Lang;

// The state of the Leaderboard and My stats screens: load the summary,
// show it, and fall back to the cached one (with its age) when the request
// fails. Holds no WatchUi, storage or network code so every state can be
// unit-tested; StatsController does the I/O.
class SummaryFlow {

    var state as Number;
    // What the screen shows: the fresh summary, or the cached one.
    var summary as WatchSummary or Null;

    function initialize() {
        state = StatsState.IDLE;
        summary = null;
    }

    // Starts (or restarts) loading. `cached` is the stored summary of the
    // linked account, shown until a fresh one arrives. Returns true when the
    // caller should now GET StatsKeys.SUMMARY_PATH.
    function start(serverUrl as String or Null, paired as Boolean, cached as WatchSummary or Null) as Boolean {
        if (!paired) {
            state = StatsState.UNPAIRED;
            summary = null;
            return false;
        }
        if (summary == null) {
            summary = cached;
        }
        if (serverUrl == null) {
            state = StatsState.NO_SERVER;
            return false;
        }
        state = StatsState.LOADING;
        return true;
    }

    // Handles the response to the summary request. `now` is the time in
    // seconds since the epoch. Returns the fresh summary for the caller to
    // cache, or null.
    function onResponse(result as ApiResult, now as Number) as WatchSummary or Null {
        if (state != StatsState.LOADING) {
            return null;
        }
        if (result.status == ApiStatus.UNAUTHORIZED) {
            state = StatsState.UNPAIRED;
            summary = null;
            return null;
        }
        if (result.status == ApiStatus.SUCCESS) {
            var fresh = WatchSummary.fromData(result.data);
            if (fresh != null) {
                fresh.savedAt = now;
                summary = fresh;
                state = StatsState.LOADED;
                return fresh;
            }
        }
        if (summary != null) {
            state = StatsState.OFFLINE;
        } else if (result.status == ApiStatus.NO_CONNECTION) {
            state = StatsState.NO_CONNECTION;
        } else {
            state = StatsState.ERROR;
        }
        return null;
    }

    // The screen closed: a response still on its way is ignored.
    function cancel() as Void {
        if (state == StatsState.LOADING) {
            state = StatsState.IDLE;
        }
    }

    // True when the screen draws `summary`; otherwise it shows the message
    // of `state`. Without a server the screen asks for one even when a
    // cached summary exists.
    function showsSummary() as Boolean {
        return summary != null && state != StatsState.UNPAIRED && state != StatsState.NO_SERVER;
    }

    // True when select should load again.
    function canRetry() as Boolean {
        return state == StatsState.OFFLINE || state == StatsState.NO_CONNECTION || state == StatsState.ERROR;
    }

    // How old the shown summary is, in seconds, or null when none is shown
    // or its time is unknown.
    function ageSeconds(now as Number) as Number or Null {
        var shown = summary;
        if (shown == null) {
            return null;
        }
        var savedAt = shown.savedAt;
        if (savedAt == null) {
            return null;
        }
        return now - savedAt;
    }
}
