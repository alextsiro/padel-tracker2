import Toybox.Lang;

// Handles every action on the match screen: a point for either team, undo,
// end and discard. Saves the match with MatchStore after every change, so an
// unfinished match can be resumed when the app starts again. Sends the
// score to the server while scoring through `live` (LivePublisher, #192).
// Holds no WatchUi code; the match view only draws `match`.
class MatchController {

    var match as PadelMatch;
    // The idempotency key sent with the match (see MatchKey), made once when
    // the match starts and stored with it.
    var key as String;
    // Publishes the live score (#192). Tests replace it with one on a fake
    // client.
    var live as LivePublisher;

    // True once the user ended the match early with "End match".
    private var _ended as Boolean;

    // When the match ended on this screen (match point or End match), in the
    // milliseconds of the `now` passed in (System.getTimer() on the watch),
    // or null when it is not over or was over when resumed.
    private var _overAt as Number or Null;

    function initialize(padelMatch as PadelMatch, ended as Boolean, matchKey as String) {
        match = padelMatch;
        _ended = ended;
        key = matchKey;
        _overAt = null;
        live = new LivePublisher(LivePublisher.client(), matchKey);
    }

    // Starts a new match with the chosen options and saves it, with the
    // players chosen at setup on a linked watch (MatchStore.saveLineup()).
    // Only here is a stored match replaced (the New match prompt asks first
    // and leaves it in place until Start).
    static function start(setup as MatchSetup) as MatchController {
        endStoredLiveMatch(LivePublisher.client());
        MatchStore.clear();
        var controller = new MatchController(setup.newMatch(), false, MatchKey.generate());
        controller.save();
        MatchStore.saveKey(controller.key);
        var players = setup.chosenLineup();
        if (players != null) {
            MatchStore.saveLineup(players);
        }
        return controller;
    }

    // A stored match is about to be replaced ("Discard, start new" then
    // Start): ends its live match on the server through `client` (null
    // when no server is set), like Discard.
    static function endStoredLiveMatch(client as ApiClient or Null) as Void {
        var storedKey = MatchStore.key();
        if (MatchStore.hasMatch() && storedKey != null) {
            new LivePublisher(client, storedKey).end();
        }
    }

    // The stored match, or null when there is none.
    static function resume() as MatchController or Null {
        var stored = MatchStore.load();
        if (stored == null) {
            return null;
        }
        var matchKey = MatchStore.key();
        if (matchKey == null) {
            // Stored by a version without keys.
            var fresh = MatchKey.generate();
            MatchStore.saveKey(fresh);
            return new MatchController(stored, MatchStore.isEnded(), fresh);
        }
        return new MatchController(stored, MatchStore.isEnded(), matchKey);
    }

    // True when a match is stored, so starting a new one must ask before
    // it is thrown away.
    static function hasStoredMatch() as Boolean {
        return MatchStore.hasMatch();
    }

    // Records a point for the team (MatchTeam.US or MatchTeam.THEM) and
    // returns what it changed (a MatchEvent). `now` is the time in
    // milliseconds (System.getTimer() on the watch), kept when the point ends
    // the match. Nothing changes once the match is over.
    function pointFor(team as Number, now as Number) as Number {
        if (isOver()) {
            return MatchEvent.NONE;
        }
        var setsBefore = match.sets(0) + match.sets(1);
        var gamesBefore = match.games(0) + match.games(1);
        if (!match.pointWonBy(team)) {
            return MatchEvent.NONE;
        }
        save();
        live.publish(match, _ended);
        if (match.isFinished()) {
            _overAt = now;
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
            // Sent as in play again. A viewer that already showed the final
            // score keeps it; one that opens the match later sees it live.
            live.publish(match, _ended);
            return true;
        }
        if (!match.undo()) {
            return false;
        }
        save();
        live.publish(match, _ended);
        return true;
    }

    // Ends the match early at `now` (milliseconds, as for pointFor), keeping
    // the score as it is, and publishes it once as the final live state
    // (#212), so the viewers show the final score instead of a live one
    // until Save or Discard ends the live match. Returns false when the
    // match is already over.
    function endMatch(now as Number) as Boolean {
        if (isOver()) {
            return false;
        }
        _ended = true;
        _overAt = now;
        save();
        live.publish(match, _ended);
        return true;
    }

    // Throws the match away, ending its live match on the server.
    function discard() as Void {
        live.end();
        MatchStore.clear();
    }

    // The match screen opened (start, resume, or back from Players):
    // publishes the live score.
    function screenOpened() as Void {
        live.open(match, _ended);
    }

    // Save opened Players: stops publishing until the match screen opens
    // again, keeping a final state of End match still waiting to be sent
    // (Save or Discard follows).
    function screenClosed() as Void {
        live.closeForSave();
    }

    // Leaves the match screen without changing the match: it stays stored
    // and is offered again (resume prompt, or New match). Every change is
    // already saved, so this only saves once more for safety; Leave is
    // otherwise navigation.
    function leave() as Void {
        save();
        live.close();
    }

    // True when "Save" on the result screen may act at `now`
    // (System.getTimer()): the match is over and it did not end in the last
    // MatchTiming.RESULT_GUARD_MS.
    function canFinish(now as Number) as Boolean {
        if (!isOver()) {
            return false;
        }
        var overAt = _overAt;
        return overAt == null || now - overAt >= MatchTiming.RESULT_GUARD_MS;
    }

    // The match as a queued match to send, bound to the account linked now
    // (none while the watch is not linked), with the players chosen at setup
    // (MatchStore.lineup(), only those of that account) or none yet.
    function toQueued() as QueuedMatch {
        var entry = QueuedMatch.fromMatch(key, match);
        entry.bindTo(TokenStore.userId(), TokenStore.username());
        var players = MatchStore.lineup();
        if (players != null) {
            entry.lineup = players;
        }
        return entry;
    }

    // "Save" on the result screen is done: the match has been put in
    // MatchQueue, so it is no longer kept as the current match, and its live
    // match ends on the server.
    function finish() as Void {
        live.end();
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
