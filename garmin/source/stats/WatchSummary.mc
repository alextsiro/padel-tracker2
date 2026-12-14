import Toybox.Lang;

// The response of GET /api/watch/summary: the linked player's standing
// (`me`) and the top of the leaderboard (`top`). Also the shape kept by
// SummaryCache. Holds no WatchUi code so it can be unit-tested.
(:glance)
class WatchSummary {

    // Null while the player has no matches, so is not on the leaderboard.
    var rank as Number or Null;
    var played as Number;
    var wins as Number;
    var draws as Number;
    var losses as Number;
    var points as Number;
    var top as Array<LeaderboardEntry>;
    // When the summary arrived, in seconds since the epoch; null until known.
    var savedAt as Number or Null;

    function initialize() {
        rank = null;
        played = 0;
        wins = 0;
        draws = 0;
        losses = 0;
        points = 0;
        top = [] as Array<LeaderboardEntry>;
        savedAt = null;
    }

    // Parses the JSON body (or the cached copy). Returns null when `me` or
    // `top` is missing or a count is not a whole number. Malformed rows of
    // `top` are skipped.
    static function fromData(data as Object or Null) as WatchSummary or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var body = data as Dictionary;
        var mine = body.get("me");
        var list = body.get("top");
        if (!(mine instanceof Dictionary) || !(list instanceof Array)) {
            return null;
        }
        var meData = mine as Dictionary;
        var summary = new WatchSummary();
        var rankValue = meData.get("rank");
        summary.rank = rankValue instanceof Number ? rankValue as Number : null;
        var count = numberAt(meData, "played");
        if (count == null) {
            return null;
        }
        summary.played = count;
        count = numberAt(meData, "wins");
        if (count == null) {
            return null;
        }
        summary.wins = count;
        count = numberAt(meData, "draws");
        if (count == null) {
            return null;
        }
        summary.draws = count;
        count = numberAt(meData, "losses");
        if (count == null) {
            return null;
        }
        summary.losses = count;
        count = numberAt(meData, "points");
        if (count == null) {
            return null;
        }
        summary.points = count;
        var items = list as Array;
        for (var i = 0; i < items.size() && summary.top.size() < StatsKeys.MAX_TOP; i++) {
            var entry = LeaderboardEntry.fromData(items[i] as Object or Null);
            if (entry != null) {
                summary.top.add(entry);
            }
        }
        return summary;
    }

    // The summary in the API's shape, for the cache. `rank` is left out
    // while it is null.
    function toData() as Dictionary {
        var mine = {
            "played" => played,
            "wins" => wins,
            "draws" => draws,
            "losses" => losses,
            "points" => points
        } as Dictionary;
        var myRank = rank;
        if (myRank != null) {
            mine.put("rank", myRank);
        }
        var list = [] as Array<Dictionary>;
        for (var i = 0; i < top.size(); i++) {
            list.add(top[i].toData());
        }
        return {"me" => mine, "top" => list} as Dictionary;
    }

    // The row of `top` that is the linked player, or -1. Matches the stored
    // username against the (possibly shortened) name; when the name does not
    // match (for example after a rename) falls back to the one row with the
    // player's rank and points.
    function myIndex(username as String or Null) as Number {
        var byRank = -1;
        var rankMatches = 0;
        var myRank = rank;
        for (var i = 0; i < top.size(); i++) {
            var entry = top[i];
            if (username != null && StatsFormat.sameName(entry.name, username)) {
                return i;
            }
            if (myRank != null && entry.rank == myRank && entry.points == points) {
                byRank = i;
                rankMatches += 1;
            }
        }
        return rankMatches == 1 ? byRank : -1;
    }

    private static function numberAt(dict as Dictionary, key as String) as Number or Null {
        var value = dict.get(key);
        if (value instanceof Number) {
            return value as Number;
        }
        return null;
    }
}
