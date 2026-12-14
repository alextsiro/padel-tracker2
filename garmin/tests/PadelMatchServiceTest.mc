import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for service in PadelMatch (garmin/source/scoring/PadelMatch.mc)
// across tie-breaks and sets (#130). They use the helpers in PadelMatchTest.mc.
//
// Padel rules checked here: service changes after every game, and the order
// carries on from one set to the next. In a tie-break the team due to serve
// serves the first point, then service changes after the first point and
// every two points after that. After a tie-break the team that received
// first in the tie-break serves the first game of the next set.

// Asserts the server of each of the next expected.size() tie-break points,
// with the points won by team 0, team 1, team 0, ... in turn.
(:debug)
function padelServiceCheckTieBreak(match as PadelMatch, expected as Array<Number>) as Void {
    for (var i = 0; i < expected.size(); i++) {
        Test.assert(match.isTieBreak());
        Test.assertEqual(match.server(), expected[i]);
        match.pointWonBy(i % 2);
    }
}

// Team 1 serves the match and so the tie-break of the first set (12 games).
(:test)
function padelServiceTieBreakTeamOneFirstInFirstSet(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 1);
    padelMatchAlternateGames(match, 12);
    Test.assert(match.isTieBreak());
    // Points 1 to 8: 1, then 0, 0, 1, 1, 0, 0, 1.
    padelServiceCheckTieBreak(match, [1, 0, 0, 1, 1, 0, 0, 1] as Array<Number>);
    Test.assertEqual(match.points(0), 4);
    Test.assertEqual(match.points(1), 4);
    return true;
}

// Team 0 serves the match, but team 1 serves the tie-break of the second set,
// so a tie-break that followed the match's first server would fail here.
(:test)
function padelServiceTieBreakTeamOneFirstInSecondSet(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 0);
    // 6-3 to team 0: 9 games, so team 1 serves the first game of set 2.
    padelMatchAlternateGames(match, 6);
    padelMatchGames(match, 0, 3);
    Test.assertEqual(match.sets(0), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 0, 6, 3));
    Test.assertEqual(match.server(), 1);
    // To 6-6 in set 2: 12 more games, so team 1 is due to serve the tie-break.
    padelMatchAlternateGames(match, 12);
    Test.assertEqual(match.games(0), 6);
    Test.assertEqual(match.games(1), 6);
    Test.assert(match.isTieBreak());
    padelServiceCheckTieBreak(match, [1, 0, 0, 1, 1, 0, 0, 1] as Array<Number>);
    // 4-4; team 1 wins it 7-4, so the match goes to a third set.
    padelMatchPoints(match, 1, 3);
    Test.assert(!match.isTieBreak());
    Test.assertEqual(match.sets(0), 1);
    Test.assertEqual(match.sets(1), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 1, 6, 7));
    Test.assert(!match.isFinished());
    // Team 0 received first in the tie-break, so it serves set 3.
    Test.assertEqual(match.server(), 0);
    return true;
}

// After a 6-4 set (10 games) the order carries on, so the team that served the
// first game of the set serves the first game of the next set.
(:test)
function padelServiceNextSetAfterSixFour(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(3, false, 1);
    padelMatchAlternateGames(match, 8);
    padelMatchGames(match, 0, 2);
    Test.assertEqual(match.sets(0), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 0, 6, 4));
    Test.assertEqual(match.games(0), 0);
    Test.assertEqual(match.games(1), 0);
    Test.assertEqual(match.server(), 1);
    // Service still changes after the first game of the new set.
    padelMatchGames(match, 1, 1);
    Test.assertEqual(match.server(), 0);

    // The same with team 0 serving first and team 1 winning 6-4.
    var other = new PadelMatch(3, true, 0);
    padelMatchAlternateGames(other, 8);
    padelMatchGames(other, 1, 2);
    Test.assertEqual(other.sets(1), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(other), 0, 4, 6));
    Test.assertEqual(other.server(), 0);
    return true;
}

// After a tie-break set the team that received first in the tie-break serves
// the first game of the next set.
(:test)
function padelServiceNextSetAfterTieBreak(logger as Test.Logger) as Boolean {
    // Team 1 serves first in the tie-break, so team 0 serves set 2.
    var match = new PadelMatch(3, false, 1);
    padelMatchAlternateGames(match, 12);
    Test.assertEqual(match.server(), 1);
    padelMatchPoints(match, 0, 7);
    Test.assertEqual(match.sets(0), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(match), 0, 7, 6));
    Test.assert(!match.isTieBreak());
    Test.assertEqual(match.server(), 0);
    padelMatchGames(match, 0, 1);
    Test.assertEqual(match.server(), 1);

    // Team 0 serves first in the tie-break and loses it 5-7 after 12 points
    // (server of point 13 would be 0), so team 1 serves set 2.
    var other = new PadelMatch(3, false, 0);
    padelMatchAlternateGames(other, 12);
    padelMatchAlternatePoints(other, 10);
    padelMatchPoints(other, 1, 2);
    Test.assertEqual(other.sets(1), 1);
    Test.assert(padelMatchSetIs(padelMatchSetGames(other), 0, 6, 7));
    Test.assertEqual(other.server(), 1);
    return true;
}
