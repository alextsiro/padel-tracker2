import Toybox.Lang;

// The score of a live match as the linked user sees it, read from
// GET /api/watch/live/{id} (#190). The server numbers the teams from the
// scorer's side (team 1 is the scorer and the partner); this class turns
// them around so index MatchTeam.US is always the viewer's team (`myTeam`)
// and MatchTeam.THEM the other one: points, games, sets and the server are
// swapped when `myTeam` is 2. Holds no WatchUi code.
class LiveScore {

    // Display point values ("0", "15", "40", "AD", tie-break points),
    // indexed by MatchTeam.
    var points as Array<String>;
    // Games in the current set, indexed by MatchTeam.
    var games as Array<Number>;
    // Sets won, indexed by MatchTeam.
    var sets as Array<Number>;
    // The serving team: MatchTeam.US or MatchTeam.THEM.
    var server as Number;
    var tieBreak as Boolean;
    var finished as Boolean;

    function initialize(pointValues as Array<String>, gameCounts as Array<Number>, setCounts as Array<Number>,
            servingTeam as Number, isTieBreak as Boolean, isFinished as Boolean) {
        points = pointValues;
        games = gameCounts;
        sets = setCounts;
        server = servingTeam;
        tieBreak = isTieBreak;
        finished = isFinished;
    }

    // True when `team` has the advantage ("AD" on the wire).
    function isAdvantage(team as Number) as Boolean {
        return points[team].equals(LivePublishPaths.ADVANTAGE);
    }

    // True when the points of `team` are only digits, so a number font can
    // draw them.
    function hasNumericPoints(team as Number) as Boolean {
        var chars = points[team].toCharArray();
        for (var i = 0; i < chars.size(); i++) {
            var code = chars[i].toNumber();
            if (code < 48 || code > 57) {
                return false;
            }
        }
        return chars.size() > 0;
    }

    // The team that won more sets, or null when they are level. Only
    // meaningful once `finished` is true.
    function winner() as Number or Null {
        if (sets[MatchTeam.US] > sets[MatchTeam.THEM]) {
            return MatchTeam.US;
        }
        if (sets[MatchTeam.THEM] > sets[MatchTeam.US]) {
            return MatchTeam.THEM;
        }
        return null;
    }

    // Reads a response body. Null when `myTeam` is not 1 or 2, or a score
    // field is missing or malformed: `points` two strings of 1 to 8
    // characters (or whole numbers), `games` and `sets` two whole numbers
    // from 0 to 99, `server` 1 or 2, `tieBreak` and `finished` booleans.
    // `names` and `updatedAt` are not needed and not read.
    static function fromData(data as Object or Null) as LiveScore or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var body = data as Dictionary;
        var myTeam = teamNumber(body.get("myTeam") as Object or Null);
        var serving = teamNumber(body.get("server") as Object or Null);
        var pointValues = pointPair(body.get("points") as Object or Null);
        var gameCounts = countPair(body.get("games") as Object or Null);
        var setCounts = countPair(body.get("sets") as Object or Null);
        var tieBreakValue = body.get("tieBreak") as Object or Null;
        var finishedValue = body.get("finished") as Object or Null;
        if (myTeam == null || serving == null || pointValues == null || gameCounts == null || setCounts == null
                || !(tieBreakValue instanceof Boolean) || !(finishedValue instanceof Boolean)) {
            return null;
        }
        var swap = myTeam == 2;
        return new LiveScore(
            (swap ? [pointValues[1], pointValues[0]] : pointValues) as Array<String>,
            (swap ? [gameCounts[1], gameCounts[0]] : gameCounts) as Array<Number>,
            (swap ? [setCounts[1], setCounts[0]] : setCounts) as Array<Number>,
            serving == myTeam ? MatchTeam.US : MatchTeam.THEM,
            tieBreakValue as Boolean,
            finishedValue as Boolean
        );
    }

    // 1 or 2, else null.
    private static function teamNumber(value as Object or Null) as Number or Null {
        if (value instanceof Number && ((value as Number) == 1 || (value as Number) == 2)) {
            return value as Number;
        }
        return null;
    }

    // Two point values in the server's team order, or null.
    private static function pointPair(value as Object or Null) as Array<String> or Null {
        if (!(value instanceof Array) || (value as Array).size() != 2) {
            return null;
        }
        var list = value as Array;
        var first = pointValue(list[0] as Object or Null);
        var second = pointValue(list[1] as Object or Null);
        if (first == null || second == null) {
            return null;
        }
        return [first, second] as Array<String>;
    }

    // A point value: a string of 1 to 8 characters, or a whole number
    // (shown as its digits).
    private static function pointValue(value as Object or Null) as String or Null {
        if (value instanceof String) {
            var text = value as String;
            return text.length() >= 1 && text.length() <= LiveScoreKeys.MAX_POINTS_LENGTH ? text : null;
        }
        if (value instanceof Number && (value as Number) >= 0) {
            var digits = (value as Number).toString();
            return digits.length() <= LiveScoreKeys.MAX_POINTS_LENGTH ? digits : null;
        }
        return null;
    }

    // Two whole numbers from 0 to LiveScoreKeys.MAX_COUNT, or null.
    private static function countPair(value as Object or Null) as Array<Number> or Null {
        if (!(value instanceof Array) || (value as Array).size() != 2) {
            return null;
        }
        var list = value as Array;
        var first = list[0] as Object or Null;
        var second = list[1] as Object or Null;
        if (!isCount(first) || !isCount(second)) {
            return null;
        }
        return [first as Number, second as Number] as Array<Number>;
    }

    private static function isCount(value as Object or Null) as Boolean {
        return value instanceof Number && (value as Number) >= 0 && (value as Number) <= LiveScoreKeys.MAX_COUNT;
    }
}
