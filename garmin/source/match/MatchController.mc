import Toybox.Lang;

// Handles every action on the match screen: a point for either team, undo,
// end and discard. Saves the match with MatchStore after every change, so an
// unfinished match can be resumed when the app starts again. Holds no
// WatchUi code; the match view only draws `match`.
class MatchController {

    var match as PadelMatch;

    // True once the user ended the match early with "End match".
    private var _ended as Boolean;

    function initialize(padelMatch as PadelMatch, ended as Boolean) {
        match = padelMatch;
        _ended = ended;
    }

    // Starts a new match with the chosen options and saves it, replacing any
    // stored match.
    static function start(setup as MatchSetup) as MatchController {
        var controller = new MatchController(setup.newMatch(), false);
        controller.save();
        return controller;
    }

    // The stored match, or null when there is none.
    static function resume() as MatchController or Null {
        var stored = MatchStore.load();
        if (stored == null) {
            return null;
        }
        return new MatchController(stored, MatchStore.isEnded());
    }

    // Records a point for the team (MatchTeam.US or MatchTeam.THEM) and
    // returns what it changed (a MatchEvent). Nothing changes once the match
    // is over.
    function pointFor(team as Number) as Number {
        if (isOver()) {
            return MatchEvent.NONE;
        }
        var setsBefore = match.sets(0) + match.sets(1);
        var gamesBefore = match.games(0) + match.games(1);
        if (!match.pointWonBy(team)) {
            return MatchEvent.NONE;
        }
        save();
        if (match.isFinished()) {
            return MatchEvent.MATCH;
        }
        if (match.sets(0) + match.sets(1) != setsBefore) {
            return MatchEvent.SET;
        }
        if (match.games(0) + match.games(1) != gamesBefore) {
            return MatchEvent.GAME;
        }
        return MatchEvent.POINT;
    }

    // Takes back the last action: after "End match" it returns to scoring,
    // otherwise it removes the last point. Returns false when there was
    // nothing to undo.
    function undo() as Boolean {
        if (_ended) {
            _ended = false;
            save();
            return true;
        }
        if (!match.undo()) {
            return false;
        }
        save();
        return true;
    }

    // Ends the match early, keeping the score as it is. Returns false when
    // the match is already over.
    function endMatch() as Boolean {
        if (isOver()) {
            return false;
        }
        _ended = true;
        save();
        return true;
    }

    // Throws the match away.
    function discard() as Void {
        MatchStore.clear();
    }

    // Placeholder for "Save" on the result screen until the submit flow
    // (#100) exists: the match is no longer kept on the watch.
    function finish() as Void {
        MatchStore.clear();
    }

    // True when the match was won or ended early.
    function isOver() as Boolean {
        return _ended || match.isFinished();
    }

    // True when the match was ended with "End match" before anyone won.
    function isEndedEarly() as Boolean {
        return _ended && !match.isFinished();
    }

    function save() as Void {
        MatchStore.save(match, _ended);
    }
}
