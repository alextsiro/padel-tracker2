import Toybox.Lang;

// Server paths and wire values of the scoring watch's live match (#189,
// #192). See LivePublisher.
module LivePublishPaths {

    // Starts or updates the live match (the whole state every time).
    const LIVE_PATH = "/api/watch/live";
    // Ends it (idempotent on the server).
    const END_PATH = "/api/watch/live/end";
    // The point value sent for the team with advantage. Wire data read by
    // the other players' watches, not text shown on this watch.
    const ADVANTAGE = "AD";
    // The server already holds a saved match with this key: stop publishing.
    const ALREADY_SAVED = 409;
}
