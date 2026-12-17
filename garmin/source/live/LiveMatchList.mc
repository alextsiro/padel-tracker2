import Toybox.Lang;

// The body of GET /api/watch/live (#190): {"matches": [{"id", "scorer"}]},
// newest first. Malformed items are skipped. The server never lists the
// caller's own match (the one this watch scores), so nothing is filtered
// here. Holds no WatchUi code.
class LiveMatchList {

    // The valid items, newest first.
    var matches as Array<LiveMatchEntry>;

    function initialize(entries as Array<LiveMatchEntry>) {
        matches = entries;
    }

    // The newest live match (the first valid item), or null when there is
    // none.
    function newest() as LiveMatchEntry or Null {
        return matches.size() > 0 ? matches[0] : null;
    }

    function isEmpty() as Boolean {
        return matches.size() == 0;
    }

    // Reads a response body; null when it has no `matches` array. Only the
    // first LiveListKeys.MAX_MATCHES items are looked at.
    static function fromData(data as Object or Null) as LiveMatchList or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var items = (data as Dictionary).get("matches") as Object or Null;
        if (!(items instanceof Array)) {
            return null;
        }
        var list = items as Array;
        var entries = [] as Array<LiveMatchEntry>;
        for (var i = 0; i < list.size() && i < LiveListKeys.MAX_MATCHES; i++) {
            var entry = LiveMatchEntry.fromData(list[i] as Object or Null);
            if (entry != null) {
                entries.add(entry);
            }
        }
        return new LiveMatchList(entries);
    }
}
