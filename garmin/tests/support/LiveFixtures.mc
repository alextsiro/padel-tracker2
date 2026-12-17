import Toybox.Lang;

// Prepared account and players for the LivePublisher tests (#192).
(:test)
class LiveFixtures {

    // Links the watch as "ana" (id 7) with the complete lineup of
    // SyncFixtures stored for the current match. Callers keep StoredSession
    // and StoredMatch.
    static function link() as Void {
        TokenStore.save("test-token", "ana");
        TokenStore.saveUserId(7);
        MatchStore.saveLineup(SyncFixtures.lineup());
    }
}
