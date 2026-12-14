import Toybox.Lang;

// The server path and storage key of the stats screens and the glance.
(:glance)
module StatsKeys {

    const SUMMARY_PATH = "/api/watch/summary";
    // Application.Storage key of the last summary (see SummaryCache).
    const CACHE_KEY = "watchSummary";
    // Leaderboard rows kept from `top`; the server sends at most this many.
    const MAX_TOP = 10;
}
