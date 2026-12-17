import Toybox.Lang;

// Constants of the read-only live score screen (#194). Holds no WatchUi
// code.
module LiveScoreKeys {

    // GET /api/watch/live/{id} (#190): the score of one live match.
    const PATH_PREFIX = "/api/watch/live/";
    // The screen asks again this often while it is open.
    const POLL_MS = 10000;
    // How long after onShow() the screen returns to the main menu when the
    // account was forgotten or changed while it was hidden (#210): the pop
    // is not done inside onShow().
    const LEAVE_DELAY_MS = 50;
    // The match has ended (saved or discarded), is stale, or the linked user
    // is not one of its players: stop asking.
    const NOT_FOUND = 404;
    // The longest point value the server accepts (MAX_POINTS_LENGTH in
    // lib/live-match-routes.ts).
    const MAX_POINTS_LENGTH = 8;
    // The most games or sets a team may have (MAX_GAMES on the server).
    const MAX_COUNT = 99;
}
