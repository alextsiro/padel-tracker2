import Toybox.Application;
import Toybox.Lang;

// Saves the cached summary before a test and puts it back afterwards, so
// tests do not change what a simulator shows.
(:test)
class StoredSummaryCache {

    private var _value as Application.Storage.ValueType or Null;

    function initialize() {
        _value = Application.Storage.getValue(StatsKeys.CACHE_KEY);
    }

    function restore() as Void {
        var value = _value;
        if (value == null) {
            SummaryCache.clear();
        } else {
            Application.Storage.setValue(StatsKeys.CACHE_KEY, value);
        }
    }
}
