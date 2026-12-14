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
    // username against the (possibly shortened) name. When no name matches
    // (for example after a rename) falls back to the row with the player's
    // rank and points, but only when that row must be the player: it is the
    // only such row, and all players with that rank are listed. Ranks are
    // shared by tied players ("1224"), so when the player's rank is the last
    // rank of a full list, more players with it may follow off the list and
    // nothing is highlighted.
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
        if (rankMatches != 1 || !rankFullyListed(myRank as Number)) {
            return -1;
        }
        return byRank;
    }

    // True when every player with `playerRank` is in `top`: the list holds
    // the whole leaderboard, or a row after the last one with that rank has
    // a lower place.
    function rankFullyListed(playerRank as Number) as Boolean {
        var count = top.size();
        if (count < StatsKeys.MAX_TOP) {
            return true;
        }
        return top[count - 1].rank > playerRank;
    }

    private static function numberAt(dict as Dictionary, key as String) as Number or Null {
        var value = dict.get(key);
        if (value instanceof Number) {
            return value as Number;
        }
        return null;
    }
}
