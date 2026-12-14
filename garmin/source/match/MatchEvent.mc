import Toybox.Lang;

// What a point changed, as returned by MatchController.pointFor(). The
// match screen vibrates briefly on POINT and longer on GAME, SET and MATCH.
module MatchEvent {

    // Nothing was recorded (the match is over).
    const NONE = 0;
    // A point inside a game or tie-break.
    const POINT = 1;
    // The point won a game.
    const GAME = 2;
    // The point won a set.
    const SET = 3;
    // The point won the match.
    const MATCH = 4;
}
