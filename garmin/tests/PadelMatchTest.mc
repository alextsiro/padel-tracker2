import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for PadelMatch (garmin/source/scoring/PadelMatch.mc).
// Teams are 0 and 1. The helpers are (:debug), so release builds leave them out.

// The team wins `count` points in a row.
(:debug)
function padelMatchPoints(match as PadelMatch, team as Number, count as Number) as Void {
    for (var i = 0; i < count; i++) {
        match.pointWonBy(team);
    }
}

// The team wins `count` love games in a row (each game must start at 0-0).
(:debug)
function padelMatchGames(match as PadelMatch, team as Number, count as Number) as Void {
    padelMatchPoints(match, team, count * 4);
}

// `count` love games won by team 0, team 1, team 0, ... in turn.
(:debug)
function padelMatchAlternateGames(match as PadelMatch, count as Number) as Void {
    for (var i = 0; i < count; i++) {
        padelMatchGames(match, i % 2, 1);
    }
}

// `count` points won by team 0, team 1, team 0, ... in turn.
(:debug)
function padelMatchAlternatePoints(match as PadelMatch, count as Number) as Void {
    for (var i = 0; i < count; i++) {
        match.pointWonBy(i % 2);
    }
}

// The games of completed sets from result().
(:debug)
function padelMatchSetGames(match as PadelMatch) as Array<Array<Number>> {
    return match.result()["games"] as Array<Array<Number>>;
}

(:debug)
function padelMatchSetIs(setGames as Array<Array<Number>>, index as Number, team0 as Number, team1 as Number) as Boolean {
    return setGames[index][0] == team0 && setGames[index][1] == team1;
}

(:test)
function padelMatchLoveGame(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    Test.assertEqual(match.server(), 0);
    match.pointWonBy(0);
    Test.assertEqual(match.pointScore(0), 15);
    match.pointWonBy(0);
    Test.assertEqual(match.pointScore(0), 30);
    match.pointWonBy(0);
    Test.assertEqual(match.pointScore(0), 40);
    Test.assertEqual(match.pointScore(1), 0);
    match.pointWonBy(0);
    Test.assertEqual(match.games(0), 1);
    Test.assertEqual(match.games(1), 0);
    Test.assertEqual(match.points(0), 0);
    Test.assertEqual(match.points(1), 0);
    Test.assertEqual(match.server(), 1);
    Test.assert(!match.isFinished());
    return true;
}

(:test)
function padelMatchDeuceAndAdvantageBothWays(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    padelMatchPoints(match, 0, 3);
    padelMatchPoints(match, 1, 3);
    Test.assert(match.isDeuce());
    Test.assert(match.advantage() == null);
    Test.assertEqual(match.pointScore(0), 40);
    Test.assertEqual(match.pointScore(1), 40);

    match.pointWonBy(0);
    Test.assert(match.advantage() == 0);
    Test.assert(!match.isDeuce());
    match.pointWonBy(1);
    Test.assert(match.isDeuce());
    match.pointWonBy(1);
    Test.assert(match.advantage() == 1);
    match.pointWonBy(0);
    Test.assert(match.isDeuce());
    match.pointWonBy(1);
    Test.assert(match.advantage() == 1);
    Test.assertEqual(match.games(1), 0);
    match.pointWonBy(1);
    Test.assertEqual(match.games(1), 1);
    Test.assertEqual(match.games(0), 0);
    Test.assertEqual(match.points(0), 0);
    Test.assertEqual(match.points(1), 0);

    // Team 0 wins the next game from advantage.
    padelMatchPoints(match, 1, 3);
    padelMatchPoints(match, 0, 3);
    match.pointWonBy(0);
    Test.assert(match.advantage() == 0);
    match.pointWonBy(0);
    Test.assertEqual(match.games(0), 1);
    Test.assertEqual(match.games(1), 1);
    return true;
}

(:test)
function padelMatchGoldenPoint(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, true, 0);
    Test.assert(match.isGoldenPoint());
    padelMatchPoints(match, 0, 3);
    padelMatchPoints(match, 1, 3);
    Test.assert(match.isDeuce());
    Test.assert(match.advantage() == null);
    match.pointWonBy(1);
    Test.assertEqual(match.games(1), 1);
    Test.assertEqual(match.games(0), 0);
    Test.assertEqual(match.points(0), 0);
    Test.assertEqual(match.points(1), 0);

    // An advantage match does not end the game at 40-40 plus one point.
    var advantage = new PadelMatch(3, false, 0);
    Test.assert(!advantage.isGoldenPoint());
    padelMatchPoints(advantage, 0, 3);
    padelMatchPoints(advantage, 1, 4);
    Test.assertEqual(advantage.games(1), 0);
    return true;
}

(:test)
function padelMatchSixFourSet(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    padelMatchAlternateGames(match, 8);
    Test.assertEqual(match.games(0), 4);
    Test.assertEqual(match.games(1), 4);
    padelMatchGames(match, 0, 1);
    Test.assertEqual(match.sets(0), 0);
    padelMatchGames(match, 0, 1);
    Test.assertEqual(match.sets(0), 1);
    Test.assertEqual(match.sets(1), 0);
    Test.assertEqual(match.games(0), 0);
    Test.assertEqual(match.games(1), 0);
    var setGames = padelMatchSetGames(match);
    Test.assertEqual(setGames.size(), 1);
    Test.assert(padelMatchSetIs(setGames, 0, 6, 4));
    Test.assert(!match.isFinished());
    return true;
}

(:test)
function padelMatchSevenFiveSet(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    padelMatchAlternateGames(match, 10);
    padelMatchGames(match, 0, 1);
    Test.assertEqual(match.games(0), 6);
    Test.assertEqual(match.games(1), 5);
    Test.assertEqual(match.sets(0), 0);
    Test.assert(!match.isTieBreak());
    padelMatchGames(match, 0, 1);
    Test.assertEqual(match.sets(0), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 0, 7, 5));
    return true;
}

(:test)
function padelMatchSevenSixSetWithTieBreak(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    padelMatchAlternateGames(match, 12);
    Test.assert(match.isTieBreak());
    Test.assertEqual(match.games(0), 6);
    Test.assertEqual(match.games(1), 6);
    padelMatchPoints(match, 0, 6);
    Test.assertEqual(match.points(0), 6);
    Test.assertEqual(match.pointScore(0), 6);
    Test.assert(!match.isDeuce());
    Test.assertEqual(match.sets(0), 0);
    match.pointWonBy(0);
    Test.assert(!match.isTieBreak());
    Test.assertEqual(match.sets(0), 1);
    Test.assertEqual(match.games(0), 0);
    Test.assertEqual(match.points(0), 0);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 0, 7, 6));
    return true;
}

(:test)
function padelMatchTieBreakWonTenEight(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    padelMatchAlternateGames(match, 12);
    padelMatchAlternatePoints(match, 13);
    // 7-6 is not enough.
    Test.assertEqual(match.points(0), 7);
    Test.assertEqual(match.points(1), 6);
    Test.assert(match.isTieBreak());
    match.pointWonBy(1);
    padelMatchAlternatePoints(match, 2);
    Test.assertEqual(match.points(0), 8);
    Test.assertEqual(match.points(1), 8);
    Test.assert(match.isTieBreak());
    match.pointWonBy(0);
    Test.assert(match.isTieBreak());
    Test.assertEqual(match.sets(0), 0);
    match.pointWonBy(0);
    Test.assert(!match.isTieBreak());
    Test.assertEqual(match.sets(0), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 0, 7, 6));
    return true;
}

(:test)
function padelMatchServiceRotation(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 1);
    Test.assertEqual(match.server(), 1);
    padelMatchGames(match, 0, 1);
    Test.assertEqual(match.server(), 0);
    padelMatchGames(match, 1, 1);
    Test.assertEqual(match.server(), 1);

    // To 6-6: 12 games, so team 0 is due to serve the tie-break.
    var tie = new PadelMatch(3, false, 0);
    padelMatchAlternateGames(tie, 12);
    Test.assert(tie.isTieBreak());
    // Server of each point: 0, then 1, 1, 0, 0, 1, 1.
    var expected = [0, 1, 1, 0, 0, 1, 1] as Array<Number>;
    for (var i = 0; i < expected.size(); i++) {
        Test.assertEqual(tie.server(), expected[i]);
        tie.pointWonBy(i % 2);
    }
    // 4-3 after 7 points; team 0 wins it 7-3.
    padelMatchPoints(tie, 0, 3);
    Test.assertEqual(tie.sets(0), 1);
    // The team that received first in the tie-break serves the next set.
    Test.assertEqual(tie.server(), 1);
    return true;
}

(:test)
function padelMatchFullBestOfThree(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 1);
    Test.assertEqual(match.bestOf(), 3);
    // Set 1: 6-4 to team 0.
    padelMatchAlternateGames(match, 8);
    padelMatchGames(match, 0, 2);
    // Set 2: 3-6 to team 1.
    padelMatchAlternateGames(match, 6);
    padelMatchGames(match, 1, 3);
    Test.assertEqual(match.sets(0), 1);
    Test.assertEqual(match.sets(1), 1);
    Test.assert(!match.isFinished());
    Test.assert(match.winner() == null);
    // Set 3: 7-6 to team 0.
    padelMatchAlternateGames(match, 12);
    padelMatchPoints(match, 0, 7);
    Test.assert(match.isFinished());
    Test.assert(match.winner() == 0);

    var result = match.result();
    var sets = result["sets"] as Array<Number>;
    Test.assertEqual(sets[0], 2);
    Test.assertEqual(sets[1], 1);
    var setGames = result["games"] as Array<Array<Number>>;
    Test.assertEqual(setGames.size(), 3);
    Test.assert(padelMatchSetIs(setGames, 0, 6, 4));
    Test.assert(padelMatchSetIs(setGames, 1, 3, 6));
    Test.assert(padelMatchSetIs(setGames, 2, 7, 6));

    // No more points once the match is over.
    var count = match.pointCount();
    Test.assert(!match.pointWonBy(1));
    Test.assertEqual(match.pointCount(), count);
    return true;
}

(:test)
function padelMatchBestOfOne(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(1, false, 0);
    Test.assertEqual(match.bestOf(), 1);
    padelMatchGames(match, 1, 6);
    Test.assert(match.isFinished());
    Test.assert(match.winner() == 1);
    var sets = match.result()["sets"] as Array<Number>;
    Test.assertEqual(sets[0], 0);
    Test.assertEqual(sets[1], 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 0, 0, 6));

    // Anything other than 1 means best of 3; a bad first server means team 0.
    var other = new PadelMatch(5, false, 7);
    Test.assertEqual(other.bestOf(), 3);
    Test.assertEqual(other.server(), 0);
    return true;
}

(:test)
function padelMatchRejectsAnUnknownTeam(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    Test.assert(!match.pointWonBy(2));
    Test.assert(!match.pointWonBy(-1));
    Test.assertEqual(match.pointCount(), 0);
    Test.assert(match.pointWonBy(0));
    Test.assertEqual(match.pointCount(), 1);
    return true;
}

(:test)
function padelMatchUndoAcrossAGame(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    padelMatchPoints(match, 0, 4);
    Test.assertEqual(match.games(0), 1);
    Test.assertEqual(match.server(), 1);
    Test.assert(match.undo());
    Test.assertEqual(match.games(0), 0);
    Test.assertEqual(match.points(0), 3);
    Test.assertEqual(match.pointScore(0), 40);
    Test.assertEqual(match.server(), 0);
    Test.assertEqual(match.pointCount(), 3);
    return true;
}

(:test)
function padelMatchUndoAcrossASet(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    padelMatchGames(match, 0, 6);
    Test.assertEqual(match.sets(0), 1);
    Test.assert(match.undo());
    Test.assertEqual(match.sets(0), 0);
    Test.assertEqual(match.games(0), 5);
    Test.assertEqual(match.points(0), 3);
    Test.assertEqual(padelMatchSetGames(match).size(), 0);
    match.pointWonBy(0);
    Test.assertEqual(match.sets(0), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 0, 6, 0));
    return true;
}

(:test)
function padelMatchUndoAcrossATieBreak(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    // 6-5, then team 1 levels at 6-6.
    padelMatchAlternateGames(match, 11);
    padelMatchGames(match, 1, 1);
    Test.assert(match.isTieBreak());
    Test.assert(match.undo());
    Test.assert(!match.isTieBreak());
    Test.assertEqual(match.games(0), 6);
    Test.assertEqual(match.games(1), 5);
    Test.assertEqual(match.pointScore(1), 40);

    match.pointWonBy(1);
    Test.assert(match.isTieBreak());
    padelMatchPoints(match, 0, 7);
    Test.assertEqual(match.sets(0), 1);
    Test.assert(match.undo());
    Test.assert(match.isTieBreak());
    Test.assertEqual(match.sets(0), 0);
    Test.assertEqual(match.points(0), 6);
    Test.assertEqual(match.games(0), 6);
    Test.assertEqual(match.games(1), 6);
    return true;
}

(:test)
function padelMatchUndoBackToTheStart(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 1);
    Test.assert(!match.undo());
    padelMatchPoints(match, 0, 2);
    match.pointWonBy(1);
    Test.assert(match.undo());
    Test.assert(match.undo());
    Test.assert(match.undo());
    Test.assert(!match.undo());
    Test.assertEqual(match.pointCount(), 0);
    Test.assertEqual(match.points(0), 0);
    Test.assertEqual(match.points(1), 0);
    Test.assertEqual(match.server(), 1);

    // Undo also reopens a finished match.
    var finished = new PadelMatch(1, false, 0);
    padelMatchGames(finished, 0, 6);
    Test.assert(finished.isFinished());
    Test.assert(finished.undo());
    Test.assert(!finished.isFinished());
    Test.assert(finished.winner() == null);
    Test.assertEqual(finished.games(0), 5);
    Test.assertEqual(finished.points(0), 3);
    return true;
}

(:test)
function padelMatchSaveAndRestoreMidGame(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, true, 1);
    padelMatchGames(match, 1, 2);
    padelMatchPoints(match, 0, 2);
    match.pointWonBy(1);

    var data = match.toDictionary();
    Test.assertEqual(data["v"] as Number, 1);
    Test.assertEqual((data["points"] as Array<Number>).size(), 11);

    var restored = PadelMatch.fromDictionary(data);
    Test.assert(restored != null);
    var copy = restored as PadelMatch;
    Test.assert(copy.isGoldenPoint());
    Test.assertEqual(copy.bestOf(), 3);
    Test.assertEqual(copy.games(0), 0);
    Test.assertEqual(copy.games(1), 2);
    Test.assertEqual(copy.pointScore(0), 30);
    Test.assertEqual(copy.pointScore(1), 15);
    Test.assertEqual(copy.server(), match.server());
    Test.assertEqual(copy.pointCount(), 11);

    // The restored match carries on, and its undo history survived.
    padelMatchPoints(copy, 0, 2);
    Test.assertEqual(copy.games(0), 1);
    Test.assert(copy.undo());
    Test.assertEqual(copy.points(0), 3);

    // Completed sets are restored too.
    var oneSet = new PadelMatch(3, false, 0);
    padelMatchGames(oneSet, 0, 6);
    padelMatchPoints(oneSet, 1, 1);
    var again = PadelMatch.fromDictionary(oneSet.toDictionary()) as PadelMatch;
    Test.assertEqual(again.sets(0), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(again), 0, 6, 0));
    Test.assertEqual(again.points(1), 1);
    return true;
}

(:test)
function padelMatchRestoreRejectsBadData(logger as Test.Logger) as Boolean {
    Test.assert(PadelMatch.fromDictionary(null) == null);
    Test.assert(PadelMatch.fromDictionary("match") == null);
    Test.assert(PadelMatch.fromDictionary({}) == null);
    Test.assert(PadelMatch.fromDictionary({ "v" => 2, "bestOf" => 3, "golden" => 0, "firstServer" => 0, "points" => [] }) == null);
    Test.assert(PadelMatch.fromDictionary({ "v" => 1, "bestOf" => 2, "golden" => 0, "firstServer" => 0, "points" => [] }) == null);
    Test.assert(PadelMatch.fromDictionary({ "v" => 1, "bestOf" => 3, "golden" => 5, "firstServer" => 0, "points" => [] }) == null);
    Test.assert(PadelMatch.fromDictionary({ "v" => 1, "bestOf" => 3, "golden" => 0, "firstServer" => 2, "points" => [] }) == null);
    Test.assert(PadelMatch.fromDictionary({ "v" => 1, "bestOf" => 3, "golden" => 0, "firstServer" => 0, "points" => "0,1" }) == null);
    Test.assert(PadelMatch.fromDictionary({ "v" => 1, "bestOf" => 3, "golden" => 0, "firstServer" => 0, "points" => [0, 2] }) == null);
    Test.assert(PadelMatch.fromDictionary({ "v" => 1, "bestOf" => 3, "golden" => 0, "firstServer" => 0, "points" => [0, "1"] }) == null);

    // A point after the match was over is not a valid match.
    var points = [] as Array<Number>;
    for (var i = 0; i < 25; i++) {
        points.add(0);
    }
    Test.assert(PadelMatch.fromDictionary({ "v" => 1, "bestOf" => 1, "golden" => 0, "firstServer" => 0, "points" => points }) == null);

    var empty = PadelMatch.fromDictionary({ "v" => 1, "bestOf" => 1, "golden" => 0, "firstServer" => 1, "points" => [] });
    Test.assert(empty != null);
    Test.assertEqual((empty as PadelMatch).bestOf(), 1);
    Test.assertEqual((empty as PadelMatch).server(), 1);
    return true;
}
