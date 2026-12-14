import Toybox.Lang;

// One row of the watch leaderboard: rank, (shortened) name and points.
(:glance)
class LeaderboardEntry {

    var rank as Number;
    var name as String;
    var points as Number;

    function initialize(entryRank as Number, entryName as String, entryPoints as Number) {
        rank = entryRank;
        name = entryName;
        points = entryPoints;
    }

    // Reads one item of `top` from the API (or the cache); null when it is
    // not an object with a whole-number `rank` and `points` and a string `name`.
    static function fromData(data as Object or Null) as LeaderboardEntry or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var dict = data as Dictionary;
        var entryRank = dict.get("rank");
        var entryName = dict.get("name");
        var entryPoints = dict.get("points");
        if (!(entryRank instanceof Number) || !(entryName instanceof String) || !(entryPoints instanceof Number)) {
            return null;
        }
        return new LeaderboardEntry(entryRank as Number, entryName as String, entryPoints as Number);
    }

    // The entry in the API's shape, for the cache.
    function toData() as Dictionary {
        return {"rank" => rank, "name" => name, "points" => points} as Dictionary;
    }
}
