import Toybox.Application;
import Toybox.Lang;

// Saves the stored match before a test and puts it back afterwards, so tests
// do not throw away a match being played in the simulator.
(:test)
class StoredMatch {

    private var _match as Application.PropertyValueType or Null;
    private var _ended as Application.PropertyValueType or Null;

    function initialize() {
        _match = Application.Storage.getValue("currentMatch");
        _ended = Application.Storage.getValue("currentMatchEnded");
    }

    function restore() as Void {
        MatchStore.clear();
        var match = _match;
        var ended = _ended;
        if (match != null) {
            Application.Storage.setValue("currentMatch", match);
        }
        if (ended != null) {
            Application.Storage.setValue("currentMatchEnded", ended);
        }
    }
}
