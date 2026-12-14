import Toybox.Lang;

// Builds the body of POST /api/matches (see validateMatchInput() in
// lib/matches.ts) from a queued match. Team 1 is the linked user and the
// partner, team 2 the opponents; a known player is sent by user id, a guest
// by name, and the linked user by username.
class MatchPayload {

    // The body, or null while a player is missing.
    static function build(entry as QueuedMatch, username as String) as Dictionary or Null {
        var lineup = entry.lineup;
        var partner = lineup.get(SyncKeys.PARTNER);
        var first = lineup.get(SyncKeys.OPPONENT_1);
        var second = lineup.get(SyncKeys.OPPONENT_2);
        if (partner == null || first == null || second == null) {
            return null;
        }
        return {
            "team1_player1" => {"username" => username},
            "team1_player2" => partner.toSlot(),
            "team2_player1" => first.toSlot(),
            "team2_player2" => second.toSlot(),
            "team1_sets" => entry.setsUs,
            "team2_sets" => entry.setsThem
        } as Dictionary;
    }
}
