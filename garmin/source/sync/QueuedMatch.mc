import Toybox.Lang;

// A finished match waiting to be sent to the server: its idempotency key,
// the picked players, the sets won by each team, whether the server
// refused it (with the server's error message) and the account it belongs
// to.
//
// The account is the one linked when the match was saved: its user id and,
// as a fallback while the id is not known yet, its username. A match queued
// before matches recorded their account (#156) is bound to the account
// still linked on the first start after the update
// (MatchQueue.bindLegacyMatches()). A match saved while the watch was not
// linked, or a legacy one with no account linked at that start, has
// neither: it is bound to the first account that sends it (MatchSync), so
// it is never sent as two different accounts.
class QueuedMatch {

    var key as String;
    var lineup as Lineup;
    // Sets won by the linked user's team ("Us") and by the opponents.
    var setsUs as Number;
    var setsThem as Number;
    // SyncKeys.STATUS_PENDING or SyncKeys.STATUS_REFUSED.
    var status as Number;
    // The server's error for a refused match, when it sent one.
    var error as String or Null;
    // The account the match belongs to, or null while it is not bound.
    var accountId as Number or Null;
    var accountName as String or Null;

    function initialize(matchKey as String, players as Lineup, us as Number, them as Number) {
        key = matchKey;
        lineup = players;
        setsUs = us;
        setsThem = them;
        status = SyncKeys.STATUS_PENDING;
        error = null;
        accountId = null;
        accountName = null;
    }

    // The entry for a finished match.
    static function fromMatch(matchKey as String, match as PadelMatch) as QueuedMatch {
        return new QueuedMatch(matchKey, new Lineup(), match.sets(MatchTeam.US), match.sets(MatchTeam.THEM));
    }

    // Binds the match to the account `userId` / `username` (either may be
    // null when unknown), filling only what is not set yet. Returns true when
    // something changed.
    function bindTo(userId as Number or Null, username as String or Null) as Boolean {
        var changed = false;
        if (accountId == null && userId != null) {
            accountId = userId;
            changed = true;
        }
        if (accountName == null && username != null) {
            accountName = username;
            changed = true;
        }
        return changed;
    }

    // True when the match belongs to an account other than the linked one
    // (`userId` / `username`, null when unknown): such a match is not sent
    // and can only be discarded. Compares ids when both are known, else
    // usernames; a match that is not bound belongs to no other account.
    function isOtherAccount(userId as Number or Null, username as String or Null) as Boolean {
        var mine = accountId;
        if (mine != null && userId != null) {
            return mine != userId;
        }
        var myName = accountName;
        if (myName != null && username != null) {
            return !myName.equals(username);
        }
        return false;
    }

    // True when Change players is offered: the server refused the match and
    // it belongs to the linked account (or to none yet).
    function canChangePlayers(userId as Number or Null, username as String or Null) as Boolean {
        return isRefused() && !isOtherAccount(userId, username);
    }

    function isRefused() as Boolean {
        return status == SyncKeys.STATUS_REFUSED;
    }

    // Marks the match as refused by the server.
    function refuse(message as String or Null) as Void {
        status = SyncKeys.STATUS_REFUSED;
        error = message;
    }

    // Makes a refused match wait to be sent again (after a correction).
    function retry() as Void {
        status = SyncKeys.STATUS_PENDING;
        error = null;
    }

    function toData() as Dictionary {
        var data = {
            "key" => key,
            "players" => lineup.toData(),
            "us" => setsUs,
            "them" => setsThem,
            "status" => status
        } as Dictionary;
        var message = error;
        if (message != null) {
            data.put("error", message);
        }
        var id = accountId;
        if (id != null) {
            data.put("accountId", id);
        }
        var name = accountName;
        if (name != null) {
            data.put("accountName", name);
        }
        return data;
    }

    // Reads toData(); null when the key or the sets cannot be read. An
    // account that cannot be read is left unset.
    static function fromData(data as Object or Null) as QueuedMatch or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var dict = data as Dictionary;
        var matchKey = dict.get("key") as Object or Null;
        var us = dict.get("us") as Object or Null;
        var them = dict.get("them") as Object or Null;
        if (!MatchKey.isValid(matchKey) || !(us instanceof Number) || !(them instanceof Number)) {
            return null;
        }
        var entry = new QueuedMatch(matchKey as String, Lineup.fromData(dict.get("players") as Object or Null),
            us as Number, them as Number);
        var savedStatus = dict.get("status") as Object or Null;
        if (savedStatus instanceof Number && (savedStatus as Number) == SyncKeys.STATUS_REFUSED) {
            var message = dict.get("error") as Object or Null;
            entry.refuse(message instanceof String ? message as String : null);
        }
        var id = dict.get("accountId") as Object or Null;
        var name = dict.get("accountName") as Object or Null;
        entry.bindTo(id instanceof Number ? id as Number : null,
            name instanceof String && (name as String).length() > 0 ? name as String : null);
        return entry;
    }
}
