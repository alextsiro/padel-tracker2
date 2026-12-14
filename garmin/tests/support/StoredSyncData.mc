import Toybox.Application;
import Toybox.Lang;

// Saves the match queue, the cached player list and the "legacy matches
// bound" mark before a test and puts them back afterwards, so tests do not
// change what a simulator holds.
(:test)
class StoredSyncData {

    private var _queue as Application.Storage.ValueType or Null;
    private var _players as Application.Storage.ValueType or Null;
    private var _legacyBound as Application.Storage.ValueType or Null;

    function initialize() {
        _queue = Application.Storage.getValue(SyncKeys.QUEUE_KEY);
        _players = Application.Storage.getValue(SyncKeys.PLAYERS_KEY);
        _legacyBound = Application.Storage.getValue(SyncKeys.LEGACY_BOUND_KEY);
    }

    // Empties the queue, the player cache and the mark for the test.
    function clear() as Void {
        Application.Storage.deleteValue(SyncKeys.QUEUE_KEY);
        Application.Storage.deleteValue(SyncKeys.LEGACY_BOUND_KEY);
        PlayerCache.clear();
    }

    function restore() as Void {
        clear();
        var queue = _queue;
        var players = _players;
        if (queue != null) {
            Application.Storage.setValue(SyncKeys.QUEUE_KEY, queue);
        }
        if (players != null) {
            Application.Storage.setValue(SyncKeys.PLAYERS_KEY, players);
        }
        var legacyBound = _legacyBound;
        if (legacyBound != null) {
            Application.Storage.setValue(SyncKeys.LEGACY_BOUND_KEY, legacyBound);
        }
    }
}
