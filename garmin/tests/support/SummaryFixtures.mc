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
}
