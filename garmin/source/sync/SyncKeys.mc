import Toybox.Lang;

// Server paths, storage keys and shared constants of match submission.
module SyncKeys {

    const MATCHES_PATH = "/api/matches";
    const PLAYERS_PATH = "/api/watch/players";
    // Application.Storage key of the matches waiting to be sent (MatchQueue).
    const QUEUE_KEY = "matchQueue";
    // Application.Storage key of the last player list (PlayerCache).
    const PLAYERS_KEY = "watchPlayers";
    // Application.Storage key set once MatchQueue.bindLegacyMatches() ran
    // (#167), so it runs only on the first start after the update.
    const LEGACY_BOUND_KEY = "queueAccountsBound";
    // Application.Storage key of the players chosen at New match setup for
    // the current match (MatchStore.lineup(), #191).
    const LINEUP_KEY = "currentMatchLineup";

    // Status of a queued match: waiting to be sent, or refused by the server
    // (kept for correction or discard, never retried on its own).
    const STATUS_PENDING = 0;
    const STATUS_REFUSED = 1;

    // Positions in a Lineup.
    const PARTNER = 0;
    const OPPONENT_1 = 1;
    const OPPONENT_2 = 2;

    // Players kept from GET /api/watch/players; the server sends at most 20.
    const MAX_PLAYERS = 20;
    // Most matches kept in the queue; Save refuses a new one beyond this
    // (the match stays on the watch until the queue is synced).
    const MAX_QUEUE = 25;

    // "Guest" entries offered after the player list.
    const GUESTS = 3;
}
