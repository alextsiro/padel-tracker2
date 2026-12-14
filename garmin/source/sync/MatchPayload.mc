import Toybox.Lang;

// Builds the body of POST /api/matches (see validateMatchInput() in
// lib/matches.ts) from a queued match. Team 1 is the linked user and the
// partner, team 2 the opponents; a known player and the linked user are sent
// by user id ({"userId": id}, see lookupPlayer() in lib/players.ts), a guest
// by name. The linked user is never sent by name: on old data a guest whose
// name differs only in letter case could be found instead (#156).
class MatchPayload {

    // The body, or null while a player is missing.
    static function build(entry as QueuedMatch, userId as Number) as Dictionary or Null {
        var lineup = entry.lineup;
        var partner = lineup.get(SyncKeys.PARTNER);
        var first = lineup.get(SyncKeys.OPPONENT_1);
        var second = lineup.get(SyncKeys.OPPONENT_2);
        if (partner == null || first == null || second == null) {
            return null;
        }
        return {
            "team1_player1" => {"userId" => userId},
            "team1_player2" => partner.toSlot(),
            "team2_player1" => first.toSlot(),
            "team2_player2" => second.toSlot(),
            "team1_sets" => entry.setsUs,
            "team2_sets" => entry.setsThem
        } as Dictionary;
    }
}
