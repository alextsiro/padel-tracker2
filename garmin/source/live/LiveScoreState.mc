import Toybox.Lang;

// The states of the live score screen (see LiveScoreFlow).
module LiveScoreState {

    // Nothing started yet.
    const IDLE = 0;
    // Waiting for the first score.
    const LOADING = 1;
    // The last answer was a fresh score.
    const LIVE = 2;
    // The last request failed (no connection, a server error or a body the
    // watch cannot read): the last score, if any, is shown as not current
    // and the screen keeps asking.
    const OFFLINE = 3;
    // The score says the match is over: the final score is shown and the
    // screen stops asking.
    const FINISHED = 4;
    // 404: the match is no longer live (saved, discarded or stale). The
    // screen says so and stops asking.
    const ENDED = 5;
    // The watch is not linked (or a 401 forgot the account).
    const UNPAIRED = 6;
    // The `serverUrl` setting is empty.
    const NO_SERVER = 7;
    // The screen closed: nothing is asked and answers are ignored.
    const CLOSED = 8;
}
