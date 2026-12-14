import Toybox.Lang;

// The states of the Leaderboard and My stats screens (see SummaryFlow).
module StatsState {

    // Nothing started yet.
    const IDLE = 0;
    // The watch is not linked to an account.
    const UNPAIRED = 1;
    // The `serverUrl` setting is empty.
    const NO_SERVER = 2;
    // Waiting for GET /api/watch/summary.
    const LOADING = 3;
    // A fresh summary arrived.
    const LOADED = 4;
    // The request failed; the cached summary is shown with its age.
    const OFFLINE = 5;
    // The phone or network could not be reached and nothing is cached.
    const NO_CONNECTION = 6;
    // The server answered with an unexpected status or body and nothing is cached.
    const ERROR = 7;
}
