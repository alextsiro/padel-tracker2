import Toybox.Application;
import Toybox.Lang;

// Keeps the match being played in Application.Storage, so it survives the
// app closing. Storage keys: "currentMatch" (PadelMatch.toDictionary()),
// "currentMatchEnded" (true once the user ended it early),
// "currentMatchKey" (its idempotency key, see MatchKey) and
// SyncKeys.LINEUP_KEY (the players chosen before the match on a linked
// watch, with the account they were chosen under; see lineup()).
class MatchStore {

    static function save(match as PadelMatch, ended as Boolean) as Void {
        Application.Storage.setValue("currentMatch", match.toDictionary() as Application.Storage.ValueType);
        Application.Storage.setValue("currentMatchEnded", ended);
    }

    // The stored match, or null when there is none or it cannot be read.
    static function load() as PadelMatch or Null {
        return PadelMatch.fromDictionary(Application.Storage.getValue("currentMatch"));
    }

    // True when a match is stored, without reading it.
    static function hasMatch() as Boolean {
        return Application.Storage.getValue("currentMatch") instanceof Dictionary;
    }

    // True when the stored match was ended early with "End match".
    static function isEnded() as Boolean {
        var ended = Application.Storage.getValue("currentMatchEnded");
        return ended instanceof Boolean && (ended as Boolean);
    }

    // The idempotency key of the stored match, or null when there is none.
    static function key() as String or Null {
        var value = Application.Storage.getValue("currentMatchKey");
        return MatchKey.isValid(value) ? value as String : null;
    }

    static function saveKey(matchKey as String) as Void {
        Application.Storage.setValue("currentMatchKey", matchKey);
    }

    // Keeps the players chosen for the current match, bound to the account
    // linked now (user id when known, and username), like a QueuedMatch.
    static function saveLineup(players as Lineup) as Void {
        var data = {"players" => players.toData(), "accountName" => TokenStore.username()} as Dictionary;
        var id = TokenStore.userId();
        if (id != null) {
            data.put("accountId", id);
        }
        Application.Storage.setValue(SyncKeys.LINEUP_KEY, data as Application.Storage.ValueType);
    }

    // The players chosen for the current match, or null when none were
    // chosen. A lineup of another account, or any lineup while the watch is
    // not linked, is dropped (it was picked from that account's player list)
    // and null returned. Compares user ids when both are known, else
    // usernames (as QueuedMatch.isOtherAccount()). The lineup may be
    // incomplete (started without players): check Lineup.isComplete().
    static function lineup() as Lineup or Null {
        var stored = Application.Storage.getValue(SyncKeys.LINEUP_KEY);
        if (!(stored instanceof Dictionary)) {
            return null;
        }
        var data = stored as Dictionary;
        var username = TokenStore.username();
        var userId = TokenStore.userId();
        var id = data.get("accountId") as Object or Null;
        var name = data.get("accountName") as Object or Null;
        var mine = false;
        if (username != null) {
            mine = id instanceof Number && userId != null
                ? (id as Number) == userId : name instanceof String && username.equals(name as String);
        }
        if (!mine) {
            clearLineup();
            return null;
        }
        return Lineup.fromData(data.get("players") as Object or Null);
    }

    static function clearLineup() as Void {
        Application.Storage.deleteValue(SyncKeys.LINEUP_KEY);
    }

    static function clear() as Void {
        Application.Storage.deleteValue("currentMatch");
        Application.Storage.deleteValue("currentMatchEnded");
        Application.Storage.deleteValue("currentMatchKey");
        clearLineup();
    }
}
