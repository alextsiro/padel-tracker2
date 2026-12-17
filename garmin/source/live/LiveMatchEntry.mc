import Toybox.Lang;

// One live match from GET /api/watch/live (#190): a match the linked user
// plays in right now, scored on another player's watch. It is the id of the
// main menu's Live match entry, so selecting the entry knows which match to
// open (#194). Holds no WatchUi code.
class LiveMatchEntry {

    // The live match id, for GET /api/watch/live/{id}.
    var id as Number;
    // The scorer's name (already shortened by the server).
    var scorer as String;

    function initialize(matchId as Number, scorerName as String) {
        id = matchId;
        scorer = scorerName;
    }

    // Reads one item of the `matches` array; null when `id` is not a
    // positive whole number or `scorer` is not a non-empty string.
    static function fromData(data as Object or Null) as LiveMatchEntry or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var dict = data as Dictionary;
        var matchId = dict.get("id") as Object or Null;
        var scorerName = dict.get("scorer") as Object or Null;
        if (!(matchId instanceof Number) || (matchId as Number) <= 0) {
            return null;
        }
        if (!(scorerName instanceof String) || (scorerName as String).length() == 0) {
            return null;
        }
        return new LiveMatchEntry(matchId as Number, scorerName as String);
    }
}
