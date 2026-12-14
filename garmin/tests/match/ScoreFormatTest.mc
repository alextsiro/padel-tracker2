import Toybox.Lang;
import Toybox.Test;

(:test)
function scoreFormatShowsPointsAndAdvantage(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    Test.assert("0".equals(ScoreFormat.points(match, MatchTeam.US, "AD")));
    match.pointWonBy(MatchTeam.US);
    Test.assert("15".equals(ScoreFormat.points(match, MatchTeam.US, "AD")));
    match.undo();
    // 3-3 (deuce), then a point for Us: advantage.
    padelMatchAlternatePoints(match, 6);
    Test.assert("40".equals(ScoreFormat.points(match, MatchTeam.US, "AD")));
    match.pointWonBy(MatchTeam.US);
    Test.assert("AD".equals(ScoreFormat.points(match, MatchTeam.US, "AD")));
    Test.assert("40".equals(ScoreFormat.points(match, MatchTeam.THEM, "AD")));
    return true;
}

(:test)
function scoreFormatShowsTieBreakPoints(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, true, 0);
    padelMatchAlternateGames(match, 12);
    Test.assert(match.isTieBreak());
    padelMatchPoints(match, MatchTeam.THEM, 5);
    Test.assert("5".equals(ScoreFormat.points(match, MatchTeam.THEM, "AD")));
    Test.assert("0".equals(ScoreFormat.points(match, MatchTeam.US, "AD")));
    return true;
}

(:test)
function scoreFormatListsSetGames(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, true, 0);
    Test.assert("".equals(ScoreFormat.setGames(match, true)));
    padelMatchGames(match, MatchTeam.US, 6);
    padelMatchGames(match, MatchTeam.THEM, 2);
    Test.assert("6-0".equals(ScoreFormat.setGames(match, false)));
    Test.assert("6-0 0-2".equals(ScoreFormat.setGames(match, true)));
    Test.assert("2-1".equals(ScoreFormat.pair(2, 1)));
    return true;
}
