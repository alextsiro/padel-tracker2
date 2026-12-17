import Toybox.Lang;

// Sends the score of the match being played to the server while scoring
// (#192), so the other players' watches can show it read-only. Owned by the
// match's MatchController; holds no WatchUi code.
//
// - publish() sends POST /api/watch/live with the whole state (body()), so
//   nothing ever has to be replayed. It is called when the match screen
//   opens (start, resume, back from Players), after every point and undo,
//   and once when the scorer uses End match (#212). `endedEarly` (the match
//   was stopped with End match) makes the state `finished`, so the viewers
//   show the final score and stop asking, as for a won match.
// - end() sends POST /api/watch/live/end once, on Discard and when the match
//   is saved (put in the queue). Nothing is sent after it.
// - Only while the watch is linked, a server URL is set (the client is not
//   null) and the players chosen at setup are complete. The lineup is read
//   from MatchStore.lineup() every time, so after an account change or a
//   401 (Session.forget() deletes it) nothing more is sent.
// - Scoring never waits: at most one request is in flight. While one is,
//   only "the match changed" is kept, and the state as it is then is sent
//   when the answer arrives. A failure is dropped; the next change sends
//   the whole state again. A 409 (the key was already saved as a match)
//   stops publishing.
// - The client has no 401 handler (client()), so a 401 only forgets the
//   account under ApiClient's per-request token rule and never opens a
//   screen over the match; the match stays stored.
// - close() (Leave) and closeForSave() (Save opening Players) stop
//   publishing until open() and cancels the
//   client like the other controllers do. A publish still on its way is
//   not forgotten: its answer is awaited (it sends nothing while closed),
//   so an end() that follows (Save match) is sent only after it and the
//   late publish cannot bring the live match back (#207).
// - The final state of End match (#212) is not dropped by Save or Discard:
//   when it waits
//   behind a request in flight, closeForSave() (Save opening Players) and
//   end() keep it, it is sent when that request is answered (even with the
//   screen closed, with the players read when it was kept, since
//   MatchStore.clear() follows end()), and a waiting end() is sent only
//   after it is answered: point, final state, end, one request at a time.
//   It is sent only for the account it was kept under (same token), and
//   so is a waiting end(): both are dropped when the token changed. Leave
//   (close()) drops it: the match may then be replaced and its live match
//   ended through another publisher, and a late final state would bring it
//   back; resuming publishes it again (open()).
// - No timers: requests happen only on score changes.
class LivePublisher {

    private var _client as ApiClient or Null;
    private var _key as String;
    // The match screen is showing (between open() and close()).
    private var _open as Boolean;
    // A request of this publisher is in flight.
    private var _inFlight as Boolean;
    // The match changed while a request was in flight; sent when it returns.
    private var _pending as PadelMatch or Null;
    // Whether the pending match was ended with End match: then it is the
    // final state, kept through closeForSave() and end().
    private var _pendingEndedEarly as Boolean;
    // The players read when the pending match was kept.
    private var _pendingPlayers as Lineup or Null;
    // The token stored when the pending match was kept.
    private var _pendingToken as String or Null;
    // end() was called: nothing more is published.
    private var _ended as Boolean;
    // end() waits for the request in flight before it is sent.
    private var _endWaiting as Boolean;
    // The token stored when the waiting end was queued.
    private var _endToken as String or Null;
    // The server answered 409: the match is already saved.
    private var _stopped as Boolean;

    // `client` is null when no server is set; `matchKey` is the match's
    // idempotency key (MatchStore.key()), the same one the match is
    // submitted with, so the server drops the live match when it is saved.
    function initialize(client as ApiClient or Null, matchKey as String) {
        _client = client;
        _key = matchKey;
        _open = false;
        _inFlight = false;
        _pending = null;
        _pendingEndedEarly = false;
        _pendingPlayers = null;
        _pendingToken = null;
        _ended = false;
        _endWaiting = false;
        _endToken = null;
        _stopped = false;
    }

    // The client for the configured server, without a 401 handler (see
    // above), or null when no server is set.
    static function client() as ApiClient or Null {
        var server = ServerConfig.serverUrl();
        if (server == null) {
            return null;
        }
        return new ApiClient(server, null);
    }

    // The match screen opened: publishes the match as it is now
    // (`endedEarly` as for publish()).
    function open(match as PadelMatch, endedEarly as Boolean) as Boolean {
        _open = true;
        return publish(match, endedEarly);
    }

    // The match screen closed without ending the match (Leave): drops what
    // waits, so nothing is published until open(). A request still in
    // flight keeps
    // its answer (which publishes nothing while closed), so end() and a
    // later publish wait for it: one request at a time, in order. With
    // nothing in flight the client is cancelled.
    function close() as Void {
        _pending = null;
        _pendingPlayers = null;
        closeForSave();
    }

    // Save opened Players: like close(), but a waiting final state of End
    // match is kept and sent (see above), since Save or Discard follows.
    function closeForSave() as Void {
        _open = false;
        dropPendingUnlessFinal();
        if (_inFlight) {
            return;
        }
        var client = _client;
        if (client != null) {
            client.cancel();
        }
    }

    // The match changed: sends its whole state, or keeps it for when the
    // request in flight returns. `endedEarly` is true while the match is
    // stopped with End match (it is then sent as finished). Returns true
    // when it was sent or kept, false when nothing is published (see
    // canSend()).
    function publish(match as PadelMatch, endedEarly as Boolean) as Boolean {
        if (!_open || _ended || _stopped) {
            return false;
        }
        var players = sendableLineup();
        if (players == null) {
            return false;
        }
        if (_inFlight) {
            _pending = match;
            _pendingEndedEarly = endedEarly;
            _pendingPlayers = players;
            _pendingToken = TokenStore.token();
            return true;
        }
        send(body(_key, players, match, endedEarly));
        return true;
    }

    // The match was discarded or saved: sends POST /api/watch/live/end once
    // (after the request in flight, if any), and nothing after it. Call it
    // before MatchStore.clear(), which deletes the lineup it checks.
    function end() as Void {
        if (_ended) {
            return;
        }
        _ended = true;
        dropPendingUnlessFinal();
        if (_stopped || sendableLineup() == null) {
            release();
            return;
        }
        if (_inFlight) {
            _endWaiting = true;
            _endToken = TokenStore.token();
            return;
        }
        sendEnd();
    }

    // True while publishing can happen at all: linked, a server set and the
    // players complete (and not ended or stopped by a 409).
    function canSend() as Boolean {
        return !_ended && !_stopped && sendableLineup() != null;
    }

    // True once the server said the match is already saved.
    function isStopped() as Boolean {
        return _stopped;
    }

    // True while a request of this publisher is in flight.
    function isInFlight() as Boolean {
        return _inFlight;
    }

    function onPublishResponse(result as ApiResult) as Void {
        _inFlight = false;
        if (result.code == LivePublishPaths.ALREADY_SAVED) {
            _stopped = true;
            _pending = null;
        }
        var match = _pending;
        var endedEarly = _pendingEndedEarly;
        var players = _pendingPlayers;
        var token = _pendingToken;
        _pending = null;
        _pendingEndedEarly = false;
        _pendingPlayers = null;
        _pendingToken = null;
        // The final state kept through closeForSave() or end(): sent now
        // while the same account is still linked; a waiting end() follows
        // its answer.
        var current = TokenStore.token();
        if (match != null && endedEarly && (!_open || _ended) && players != null
                && TokenStore.isPaired() && current != null && current.equals(token)) {
            send(body(_key, players, match, true));
            return;
        }
        if (_endWaiting) {
            var endToken = _endToken;
            _endWaiting = false;
            _endToken = null;
            // Whether to end was decided by end(); the lineup is gone by now
            // (MatchStore.clear() follows end()). A 409, a 401 (the account
            // was forgotten) or another account linked since end() (a new
            // token) cancels it, the same rule as the kept final state.
            if (_stopped || !TokenStore.isPaired() || current == null
                    || !current.equals(endToken)) {
                release();
            } else {
                sendEnd();
            }
            return;
        }
        if (match != null) {
            publish(match, endedEarly);
        }
    }

    // The answer to the end call is not needed (the client is cancelled
    // right after sending it); kept as the request's callback.
    function onEndResponse(result as ApiResult) as Void {
    }

    // The body of POST /api/watch/live: the key, the three other players
    // (as POST /api/matches slots: {"userId": id} or a guest name) and the
    // state. Team 1 is the scorer and the partner ("Us", MatchTeam.US);
    // `points` are display values ("0", "15", "30", "40", "AD" for the team
    // with advantage, or the tie-break points), `server` is 1 or 2.
    // `finished` is true once a team has won or, with `endedEarly`, when
    // the scorer stopped the match with End match: the score is then the
    // final one as it stood, and the sets may be level.
    static function body(matchKey as String, players as Lineup, match as PadelMatch,
            endedEarly as Boolean) as Dictionary {
        var us = MatchTeam.US;
        var them = MatchTeam.THEM;
        return {
            "key" => matchKey,
            "players" => {
                "partner" => (players.get(SyncKeys.PARTNER) as WatchPlayer).toSlot(),
                "opponent1" => (players.get(SyncKeys.OPPONENT_1) as WatchPlayer).toSlot(),
                "opponent2" => (players.get(SyncKeys.OPPONENT_2) as WatchPlayer).toSlot()
            },
            "state" => {
                "points" => [
                    ScoreFormat.points(match, us, LivePublishPaths.ADVANTAGE),
                    ScoreFormat.points(match, them, LivePublishPaths.ADVANTAGE)
                ],
                "games" => [match.games(us), match.games(them)],
                "sets" => [match.sets(us), match.sets(them)],
                "server" => match.server() == us ? 1 : 2,
                "tieBreak" => match.isTieBreak(),
                "finished" => endedEarly || match.isFinished()
            }
        } as Dictionary;
    }

    // Drops the waiting state unless it is the final state of End match.
    private function dropPendingUnlessFinal() as Void {
        if (!_pendingEndedEarly) {
            _pending = null;
            _pendingPlayers = null;
        }
    }

    // The complete lineup of the linked account when a server is set, or
    // null when nothing may be sent.
    private function sendableLineup() as Lineup or Null {
        if (_client == null || !TokenStore.isPaired()) {
            return null;
        }
        var players = MatchStore.lineup();
        if (players == null || !players.isComplete()) {
            return null;
        }
        return players;
    }

    private function send(data as Dictionary) as Void {
        var client = _client;
        if (client == null) {
            return;
        }
        _inFlight = true;
        client.post(LivePublishPaths.LIVE_PATH, data, method(:onPublishResponse));
    }

    // Sends the single end call and cancels the client, so its answer
    // reaches nothing and no request follows.
    private function sendEnd() as Void {
        var client = _client;
        if (client != null) {
            client.post(LivePublishPaths.END_PATH, {"key" => _key} as Dictionary, method(:onEndResponse));
        }
        release();
    }

    // Drops the client after cancelling it; nothing is sent after this.
    private function release() as Void {
        var client = _client;
        _client = null;
        _inFlight = false;
        if (client != null) {
            client.cancel();
        }
    }
}
