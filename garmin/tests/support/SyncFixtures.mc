import Toybox.Lang;

// Prepared players and queued matches for the sync tests.
(:test)
class SyncFixtures {

    // Partner Bea (id 2), opponents Cy (id 3) and the guest "Guest 1".
    static function lineup() as Lineup {
        var lineup = new Lineup();
        lineup.choose(SyncKeys.PARTNER, new WatchPlayer(2, "Bea"));
        lineup.choose(SyncKeys.OPPONENT_1, new WatchPlayer(3, "Cy"));
        lineup.choose(SyncKeys.OPPONENT_2, new WatchPlayer(null, "Guest 1"));
        return lineup;
    }

    // A 2-1 win with every player picked.
    static function entry(key as String) as QueuedMatch {
        return new QueuedMatch(key, lineup(), 2, 1);
    }
}
