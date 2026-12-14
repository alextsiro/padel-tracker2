import Toybox.Lang;

// A finished match waiting to be sent to the server: its idempotency key,
// the picked players, the sets won by each team and whether the server
// refused it (with the server's error message).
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

    function initialize(matchKey as String, players as Lineup, us as Number, them as Number) {
        key = matchKey;
        lineup = players;
        setsUs = us;
        setsThem = them;
        status = SyncKeys.STATUS_PENDING;
        error = null;
    }

    // The entry for a finished match.
    static function fromMatch(matchKey as String, match as PadelMatch) as QueuedMatch {
        return new QueuedMatch(matchKey, new Lineup(), match.sets(MatchTeam.US), match.sets(MatchTeam.THEM));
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
        return data;
    }

    // Reads toData(); null when the key or the sets cannot be read.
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
        return entry;
    }
}
