import Toybox.Application;
import Toybox.Lang;

// Keeps the last summary in Application.Storage (key StatsKeys.CACHE_KEY)
// with the username it belongs to and when it arrived, so the screens and
// the glance can show it offline. A cache saved for another account is
// ignored.
(:glance)
class SummaryCache {

    // Stores `summary` (its `savedAt` must be set) for `username`.
    static function save(summary as WatchSummary, username as String) as Void {
        var savedAt = summary.savedAt;
        var value = {
            "user" => username,
            "at" => savedAt == null ? 0 : savedAt,
            "summary" => summary.toData()
        } as Dictionary;
        Application.Storage.setValue(StatsKeys.CACHE_KEY, value as Application.Storage.ValueType);
    }

    // The cached summary of `username`, with `savedAt` set, or null when
    // there is none, it belongs to another account or it cannot be read.
    static function load(username as String or Null) as WatchSummary or Null {
        if (username == null) {
            return null;
        }
        var stored = Application.Storage.getValue(StatsKeys.CACHE_KEY);
        if (!(stored instanceof Dictionary)) {
            return null;
        }
        var dict = stored as Dictionary;
        var user = dict.get("user");
        var at = dict.get("at");
        if (!(user instanceof String) || !(at instanceof Number) || !(user as String).equals(username)) {
            return null;
        }
        var summary = WatchSummary.fromData(dict.get("summary") as Object or Null);
        if (summary != null) {
            summary.savedAt = at as Number;
        }
        return summary;
    }

    static function clear() as Void {
        Application.Storage.deleteValue(StatsKeys.CACHE_KEY);
    }
}
