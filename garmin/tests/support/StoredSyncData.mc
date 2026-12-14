import Toybox.Application;
import Toybox.Lang;

// Saves the match queue and the cached player list before a test and puts
// them back afterwards, so tests do not change what a simulator holds.
(:test)
class StoredSyncData {

    private var _queue as Application.Storage.ValueType or Null;
    private var _players as Application.Storage.ValueType or Null;

    function initialize() {
        _queue = Application.Storage.getValue(SyncKeys.QUEUE_KEY);
        _players = Application.Storage.getValue(SyncKeys.PLAYERS_KEY);
    }

    // Empties the queue and the player cache for the test.
    function clear() as Void {
        Application.Storage.deleteValue(SyncKeys.QUEUE_KEY);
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
    }
}
