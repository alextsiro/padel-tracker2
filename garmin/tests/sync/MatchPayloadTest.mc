import Toybox.Lang;
import Toybox.Test;

(:test)
function matchPayloadBuildsTheMatchesBody(logger as Test.Logger) as Boolean {
    var body = MatchPayload.build(SyncFixtures.entry("k1"), 7);
    Test.assert(body != null);
    var payload = body as Dictionary;
    // "Me" is sent by user id only (#156): on old data a name could find a
    // guest whose name differs only in letter case.
    var mine = payload.get("team1_player1") as Dictionary;
    Test.assertEqual(mine.get("userId") as Number, 7);
    Test.assert(!mine.hasKey("username"));
    Test.assertEqual(mine.size(), 1);
    Test.assertEqual((payload.get("team1_player2") as Dictionary).get("userId") as Number, 2);
    Test.assertEqual((payload.get("team2_player1") as Dictionary).get("userId") as Number, 3);
    Test.assert("Guest 1".equals(payload.get("team2_player2") as String));
    Test.assertEqual(payload.get("team1_sets") as Number, 2);
    Test.assertEqual(payload.get("team2_sets") as Number, 1);
    // The key travels in the Idempotency-Key header, not in the body.
    Test.assert(!payload.hasKey("client_id"));
    return true;
}

(:test)
function matchPayloadNeedsEveryPlayer(logger as Test.Logger) as Boolean {
    var lineup = new Lineup();
    lineup.choose(SyncKeys.PARTNER, new WatchPlayer(2, "Bea"));
    Test.assert(MatchPayload.build(new QueuedMatch("k1", lineup, 1, 0), 7) == null);
    return true;
}

(:test)
function matchPayloadTakesTheSetsOfAFinishedMatch(logger as Test.Logger) as Boolean {
    var match = new PadelMatch(1, true, MatchTeam.US);
    for (var i = 0; i < 24; i++) {
        match.pointWonBy(MatchTeam.THEM);
    }
    var entry = QueuedMatch.fromMatch("k1", match);
    Test.assertEqual(entry.setsUs, 0);
    Test.assertEqual(entry.setsThem, 1);
    Test.assert(!entry.lineup.isComplete());
    return true;
}

(:test)
function matchKeyIsUniqueAndFitsTheServer(logger as Test.Logger) as Boolean {
    var first = MatchKey.generate();
    var second = MatchKey.generate();
    Test.assert(MatchKey.isValid(first));
    Test.assert(first.length() <= 64);
    Test.assert(!first.equals(second));
    Test.assert(!MatchKey.isValid(""));
    Test.assert(!MatchKey.isValid(null));
    Test.assert(!MatchKey.isValid(42));
    return true;
}

(:test)
function apiClientSendsTheIdempotencyKey(logger as Test.Logger) as Boolean {
    var headers = ApiClient.keyedHeaders("abc", "w123");
    Test.assert("w123".equals(headers.get("Idempotency-Key") as String));
    Test.assert("Bearer abc".equals(headers.get("Authorization") as String));
    Test.assert(!ApiClient.keyedHeaders("abc", null).hasKey("Idempotency-Key"));
    return true;
}
