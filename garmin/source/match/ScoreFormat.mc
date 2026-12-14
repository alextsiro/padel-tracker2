import Toybox.Lang;

// Text shown on the match screen, built without WatchUi so it can be
// unit-tested. Labels that the user reads come from the caller, loaded from
// resources.
class ScoreFormat {

    // The point score of the team: "0", "15", "30", "40", the advantage label
    // for the team with advantage, or the tie-break points.
    static function points(match as PadelMatch, team as Number, advantageLabel as String) as String {
        var advantage = match.advantage();
        if (advantage != null && advantage == team) {
            return advantageLabel;
        }
        return match.pointScore(team).toString();
    }

    // The games of each completed set, for example "6-4 3-6". With
    // `includeCurrent`, the set being played is added when a game was won in
    // it (for a match ended early).
    static function setGames(match as PadelMatch, includeCurrent as Boolean) as String {
        var sets = match.result()["games"] as Array<Array<Number>>;
        var parts = [] as Array<String>;
        for (var i = 0; i < sets.size(); i++) {
            parts.add(pair(sets[i][0], sets[i][1]));
        }
        if (includeCurrent && !match.isFinished() && match.games(0) + match.games(1) > 0) {
            parts.add(pair(match.games(0), match.games(1)));
        }
        var text = "";
        for (var i = 0; i < parts.size(); i++) {
            text += (i == 0 ? "" : " ") + parts[i];
        }
        return text;
    }

    // "2-1".
    static function pair(first as Number, second as Number) as String {
        return first.toString() + "-" + second.toString();
    }
}
