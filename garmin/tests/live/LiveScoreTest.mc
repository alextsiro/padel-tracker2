import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for LiveScore (#194): parsing GET /api/watch/live/{id}
// and turning the teams so the viewer's team comes first.

(:test)
function liveScoreReadsAMatchForTeamOne(logger as Test.Logger) as Boolean {
    var score = LiveScore.fromData(LiveScoreFixtures.body(1)) as LiveScore;
    Test.assert(score != null);
    Test.assert(score.points[MatchTeam.US].equals("40"));
    Test.assert(score.points[MatchTeam.THEM].equals("15"));
    Test.assertEqual(score.games[MatchTeam.US], 3);
    Test.assertEqual(score.games[MatchTeam.THEM], 2);
    Test.assertEqual(score.sets[MatchTeam.US], 1);
    Test.assertEqual(score.sets[MatchTeam.THEM], 0);
    // Team 1 serves and the viewer is in team 1: the dot is on top.
    Test.assertEqual(score.server, MatchTeam.US);
    Test.assert(!score.tieBreak);
    Test.assert(!score.finished);
    return true;
}

(:test)
function liveScoreSwapsTheTeamsForTeamTwo(logger as Test.Logger) as Boolean {
    var score = LiveScore.fromData(LiveScoreFixtures.body(2)) as LiveScore;
    Test.assert(score != null);
    // The viewer is an opponent: their team (the server's team 2) is on top.
    Test.assert(score.points[MatchTeam.US].equals("15"));
    Test.assert(score.points[MatchTeam.THEM].equals("40"));
    Test.assertEqual(score.games[MatchTeam.US], 2);
    Test.assertEqual(score.games[MatchTeam.THEM], 3);
    Test.assertEqual(score.sets[MatchTeam.US], 0);
    Test.assertEqual(score.sets[MatchTeam.THEM], 1);
    // Team 1 serves, which is the other team: the dot is at the bottom.
    Test.assertEqual(score.server, MatchTeam.THEM);
    return true;
}

(:test)
function liveScoreMovesTheServingDotWithTheTeams(logger as Test.Logger) as Boolean {
    var data = LiveScoreFixtures.body(2);
    data.put("server", 2);
    Test.assertEqual((LiveScore.fromData(data) as LiveScore).server, MatchTeam.US);
    data.put("myTeam", 1);
    Test.assertEqual((LiveScore.fromData(data) as LiveScore).server, MatchTeam.THEM);
    return true;
}

(:test)
function liveScoreReadsAdvantageTieBreakAndNumbers(logger as Test.Logger) as Boolean {
    var score = LiveScore.fromData(LiveScoreFixtures.with("points", ["AD", "40"])) as LiveScore;
    Test.assert(score.isAdvantage(MatchTeam.US));
    Test.assert(!score.isAdvantage(MatchTeam.THEM));
    Test.assert(!score.hasNumericPoints(MatchTeam.US));
    Test.assert(score.hasNumericPoints(MatchTeam.THEM));
    // Tie-break points may arrive as numbers; they are shown as digits.
    var data = LiveScoreFixtures.with("points", [6, "5"]);
    data.put("tieBreak", true);
    score = LiveScore.fromData(data) as LiveScore;
    Test.assert(score.points[MatchTeam.US].equals("6"));
    Test.assert(score.points[MatchTeam.THEM].equals("5"));
    Test.assert(score.tieBreak);
    Test.assert(score.hasNumericPoints(MatchTeam.US));
    return true;
}

(:test)
function liveScoreNamesTheWinnerFromTheViewersSide(logger as Test.Logger) as Boolean {
    var score = LiveScore.fromData(LiveScoreFixtures.finished(1)) as LiveScore;
    Test.assert(score.finished);
    Test.assert(score.winner() == MatchTeam.US);
    // The final result is in sets: the games were reset to 0-0.
    Test.assertEqual(score.sets[MatchTeam.US], 2);
    Test.assertEqual(score.sets[MatchTeam.THEM], 1);
    score = LiveScore.fromData(LiveScoreFixtures.finished(2)) as LiveScore;
    Test.assert(score.winner() == MatchTeam.THEM);
    Test.assertEqual(score.sets[MatchTeam.US], 1);
    // Level sets (a match ended early): no winner.
    score = LiveScore.fromData(LiveScoreFixtures.with("sets", [1, 1])) as LiveScore;
    Test.assert(score.winner() == null);
    return true;
}

(:test)
function liveScoreRefusesMalformedBodies(logger as Test.Logger) as Boolean {
    Test.assert(LiveScore.fromData(null) == null);
    Test.assert(LiveScore.fromData("Live match not found") == null);
    Test.assert(LiveScore.fromData({"error" => "Live match not found"}) == null);
    var bad = [
        ["myTeam", null], ["myTeam", 3], ["myTeam", "1"],
        ["points", null], ["points", ["40"]], ["points", ["40", "15", "0"]], ["points", "40-15"],
        ["points", ["", "15"]], ["points", ["123456789", "0"]], ["points", ["40", -1]], ["points", ["40", 1.5]],
        ["points", ["40", null]],
        ["games", null], ["games", [3]], ["games", [3, -1]], ["games", [3, 100]], ["games", ["3", 2]],
        ["sets", null], ["sets", [1, 0, 0]], ["sets", [1, 2.0]],
        ["server", null], ["server", 0], ["server", 3], ["server", true],
        ["tieBreak", null], ["tieBreak", "false"], ["tieBreak", 0],
        ["finished", null], ["finished", "true"], ["finished", 1]
    ] as Array<Array>;
    for (var i = 0; i < bad.size(); i++) {
        var field = bad[i][0] as String;
        if (LiveScore.fromData(LiveScoreFixtures.with(field, bad[i][1] as Object or Null)) != null) {
            logger.debug("accepted bad " + field + " at " + i.toString());
            return false;
        }
    }
    // Fields the watch does not need may be missing.
    var data = LiveScoreFixtures.with("names", null);
    data.remove("updatedAt");
    Test.assert(LiveScore.fromData(data) != null);
    return true;
}
