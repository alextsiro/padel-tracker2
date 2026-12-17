import Toybox.Application;
import Toybox.Lang;

// Saves the stored match (with its key and the players chosen at setup) before a test and puts it back afterwards, so tests
// do not throw away a match being played in the simulator.
(:test)
class StoredMatch {

    private var _match as Application.Storage.ValueType or Null;
    private var _ended as Application.Storage.ValueType or Null;
    private var _key as Application.Storage.ValueType or Null;
    private var _lineup as Application.Storage.ValueType or Null;

    function initialize() {
        _match = Application.Storage.getValue("currentMatch");
        _ended = Application.Storage.getValue("currentMatchEnded");
        _key = Application.Storage.getValue("currentMatchKey");
        _lineup = Application.Storage.getValue(SyncKeys.LINEUP_KEY);
    }

    function restore() as Void {
        MatchStore.clear();
        var match = _match;
        var ended = _ended;
        var key = _key;
        if (match != null) {
            Application.Storage.setValue("currentMatch", match);
        }
        if (ended != null) {
            Application.Storage.setValue("currentMatchEnded", ended);
        }
        if (key != null) {
            Application.Storage.setValue("currentMatchKey", key);
        }
        var lineup = _lineup;
        if (lineup != null) {
            Application.Storage.setValue(SyncKeys.LINEUP_KEY, lineup);
        }
    }
}
