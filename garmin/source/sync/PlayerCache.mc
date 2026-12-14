import Toybox.Application;
import Toybox.Lang;

// Keeps the last player list of GET /api/watch/players in
// Application.Storage (key SyncKeys.PLAYERS_KEY) with the username it
// belongs to, so players can be picked without a connection. A list saved
// for another account is ignored.
class PlayerCache {

    static function save(players as Array<WatchPlayer>, username as String) as Void {
        var list = [] as Array<Dictionary>;
        for (var i = 0; i < players.size(); i++) {
            list.add(players[i].toData());
        }
        var value = {"user" => username, "players" => list} as Dictionary;
        Application.Storage.setValue(SyncKeys.PLAYERS_KEY, value as Application.Storage.ValueType);
    }

    // The cached players of `username`; empty when there are none, they
    // belong to another account or cannot be read.
    static function load(username as String or Null) as Array<WatchPlayer> {
        var stored = Application.Storage.getValue(SyncKeys.PLAYERS_KEY);
        if (username == null || !(stored instanceof Dictionary)) {
            return [] as Array<WatchPlayer>;
        }
        var user = (stored as Dictionary).get("user") as Object or Null;
        if (!(user instanceof String) || !(user as String).equals(username)) {
            return [] as Array<WatchPlayer>;
        }
        var players = WatchPlayer.listFromData(stored as Dictionary);
        if (players == null) {
            return [] as Array<WatchPlayer>;
        }
        return players;
    }

    static function clear() as Void {
        Application.Storage.deleteValue(SyncKeys.PLAYERS_KEY);
    }
}
