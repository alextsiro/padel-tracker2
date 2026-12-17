import Toybox.Lang;

// Bodies of GET /api/watch/live/{id} (#190) for the live score tests
// (#194). The server's team 1 is the scorer and the partner.
(:test)
class LiveScoreFixtures {

    // A match in play: team 1 leads 40-15, 3-2 in games, 1-0 in sets, and
    // team 1 serves.
    static function body(myTeam as Number) as Dictionary {
        return {
            "myTeam" => myTeam,
            "names" => [["Ana", "Bo"], ["Cy", "Di"]],
            "points" => ["40", "15"],
            "games" => [3, 2],
            "sets" => [1, 0],
            "server" => 1,
            "tieBreak" => false,
            "finished" => false,
            "updatedAt" => 1765900000000l
        };
    }

    // The same match with `key` set to `value` (null removes it).
    static function with(key as String, value as Object or Null) as Dictionary {
        var data = body(1);
        if (value == null) {
            data.remove(key);
        } else {
            data.put(key, value);
        }
        return data;
    }

    // A finished match as LivePublisher sends it (#192): games reset to
    // 0-0, team 1 won 2-1 in sets.
    static function finished(myTeam as Number) as Dictionary {
        var data = body(myTeam);
        data.put("points", ["0", "0"]);
        data.put("games", [0, 0]);
        data.put("sets", [2, 1]);
        data.put("finished", true);
        return data;
    }
}
