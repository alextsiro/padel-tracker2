import Toybox.Lang;

// Timing rules of the match screens.
module MatchTiming {

    // How long the result screen ignores Save after the match ends, in
    // milliseconds, so a second tap right after the match-winning one does
    // not save the match by accident.
    const RESULT_GUARD_MS = 1500;
}
