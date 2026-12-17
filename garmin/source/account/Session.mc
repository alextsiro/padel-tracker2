import Toybox.Lang;

// Forgets the linked account on the watch: the device token, the username
// and the user id (TokenStore.clear()), and every cache that belongs to that
// account (the stats summary and the player list). Unlink and the 401 path
// of ApiClient (ApiClient.forgetAccount(), also used when GET /api/me
// answers {"user": null}) both call forget(), so they clear the same data.
// When a new per-account cache is added, clear it here.
//
// The offline match queue (MatchQueue) is kept on purpose: unsent matches
// are user data that exist nowhere else. Each queued match records its
// account (QueuedMatch.accountId), so after a relink to another account
// MatchSync does not send it and Sync offers it for discard. The current
// match (MatchStore) is not tied to an account and is kept too, but the
// players chosen for it at setup (#191) are dropped: they come from this
// account's player list (MatchStore.lineup() also ignores another
// account's).
class Session {

    static function forget() as Void {
        TokenStore.clear();
        SummaryCache.clear();
        PlayerCache.clear();
        MatchStore.clearLineup();
    }
}
