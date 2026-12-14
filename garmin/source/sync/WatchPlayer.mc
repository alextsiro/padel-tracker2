import Toybox.Lang;

// A player who can be picked for a match: someone from
// GET /api/watch/players (with an `id`) or a guest (a name only; the server
// creates a guest player from a name it does not know).
class WatchPlayer {

    // The user id, or null for a guest.
    var id as Number or Null;
    // The name to show (the server may shorten it) or, for a guest, the name
    // sent to the server.
    var name as String;

    function initialize(playerId as Number or Null, playerName as String) {
        id = playerId;
        name = playerName;
    }

    function isGuest() as Boolean {
        return id == null;
    }

    // True when both are the same person: the same id, or guests with the
    // same name.
    function sameAs(other as WatchPlayer) as Boolean {
        var mine = id;
        var theirs = other.id;
        if (mine == null || theirs == null) {
            return mine == null && theirs == null && name.equals(other.name);
        }
        return mine == theirs;
    }

    // The player slot of POST /api/matches: {"userId": id} for a known
    // player, the name (a guest) otherwise. Shortened names are never sent
    // for known players.
    function toSlot() as Dictionary or String {
        var playerId = id;
        if (playerId == null) {
            return name;
        }
        return {"userId" => playerId} as Dictionary;
    }

    // The player for storage.
    function toData() as Dictionary {
        var data = {"name" => name} as Dictionary;
        var playerId = id;
        if (playerId != null) {
            data.put("id", playerId);
        }
        return data;
    }

    // Reads a player from toData() or one item of the API's `players`;
    // null when the name is not a non-empty string or the id is not a whole
    // number.
    static function fromData(data as Object or Null) as WatchPlayer or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var dict = data as Dictionary;
        var playerName = dict.get("name") as Object or Null;
        var playerId = dict.get("id") as Object or Null;
        if (!(playerName instanceof String) || (playerName as String).length() == 0) {
            return null;
        }
        if (playerId != null && !(playerId instanceof Number)) {
            return null;
        }
        return new WatchPlayer(playerId as Number or Null, playerName as String);
    }

    // The `players` of a GET /api/watch/players body (or of PlayerCache),
    // at most SyncKeys.MAX_PLAYERS; malformed items and guests are skipped.
    // Null when the body has no `players` array.
    static function listFromData(data as Object or Null) as Array<WatchPlayer> or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var items = (data as Dictionary).get("players") as Object or Null;
        if (!(items instanceof Array)) {
            return null;
        }
        var list = items as Array;
        var players = [] as Array<WatchPlayer>;
        for (var i = 0; i < list.size() && players.size() < SyncKeys.MAX_PLAYERS; i++) {
            var player = fromData(list[i] as Object or Null);
            if (player != null && !player.isGuest()) {
                players.add(player);
            }
        }
        return players;
    }
}
