import Toybox.Lang;

// Response bodies of GET /api/watch/summary for tests.
(:test)
class SummaryFixtures {

    // Ana is third of three; Bea is listed with a shortened name.
    static function body() as Dictionary {
        return {
            "me" => {"rank" => 3, "played" => 5, "wins" => 2, "draws" => 1, "losses" => 2, "points" => 7},
            "top" => [
                {"rank" => 1, "name" => "Bernadette Alexandr…", "points" => 12},
                {"rank" => 2, "name" => "Carlos", "points" => 9},
                {"rank" => 3, "name" => "ana", "points" => 7}
            ]
        } as Dictionary;
    }

    // A player without matches on an empty leaderboard.
    static function empty() as Dictionary {
        return {
            "me" => {"rank" => null, "played" => 0, "wins" => 0, "draws" => 0, "losses" => 0, "points" => 0},
            "top" => []
        } as Dictionary;
    }

    static function summary() as WatchSummary {
        return WatchSummary.fromData(body()) as WatchSummary;
    }

    // A full top 10 whose last row ("j", 5 points) has rank `lastRank`; the
    // rows before it are ranked 1 to 9 with 30 down to 22 points.
    static function fullTop(lastRank as Number, mineRank as Number, minePoints as Number) as WatchSummary {
        var rows = [] as Array;
        for (var i = 0; i < 9; i++) {
            rows.add({"rank" => i + 1, "name" => "p" + i, "points" => 30 - i});
        }
        rows.add({"rank" => lastRank, "name" => "j", "points" => 5});
        return WatchSummary.fromData({
            "me" => {"rank" => mineRank, "played" => 3, "wins" => 1, "draws" => 2, "losses" => 0, "points" => minePoints},
            "top" => rows
        }) as WatchSummary;
    }
}
