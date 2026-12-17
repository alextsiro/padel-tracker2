import Toybox.Lang;

// Constants of the main menu's Live match entry (#193). Holds no WatchUi
// code.
module LiveListKeys {

    // The live matches the linked user plays in (#190).
    const PATH = "/api/watch/live";
    // At most this many items of its `matches` are read (the server sends
    // at most 3).
    const MAX_MATCHES = 3;
}
