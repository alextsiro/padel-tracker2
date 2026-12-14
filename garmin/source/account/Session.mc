import Toybox.Lang;

// Forgets the linked account on the watch: the device token and username,
// and every cache that belongs to that account (the stats summary and the
// player list). Unlink and the 401 path of ApiClient both call forget(), so
// they clear the same data. When a new per-account cache is added, clear it
// here.
//
// The offline match queue (MatchQueue) is kept on purpose: unsent matches
// are user data that exist nowhere else. The current match (MatchStore) is
// not tied to an account and is kept too.
class Session {

    static function forget() as Void {
        TokenStore.clear();
        SummaryCache.clear();
        PlayerCache.clear();
    }
}
