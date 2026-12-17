import Toybox.Lang;

// The three players picked for a match besides the linked user: the partner
// and two opponents (positions in SyncKeys). A player can hold one position
// only: picking them again moves them.
class Lineup {

    private var _players as Array<WatchPlayer or Null>;

    function initialize() {
        _players = [null, null, null] as Array<WatchPlayer or Null>;
    }

    // The player at `position`, or null while none is picked.
    function get(position as Number) as WatchPlayer or Null {
        return _players[position];
    }

    // Puts `player` at `position`, taking them off any other position.
    function choose(position as Number, player as WatchPlayer) as Void {
        for (var i = 0; i < _players.size(); i++) {
            var other = _players[i];
            if (i != position && other != null && other.sameAs(player)) {
                _players[i] = null;
            }
        }
        _players[position] = player;
    }

    // How many positions are filled (0 to 3).
    function count() as Number {
        var filled = 0;
        for (var i = 0; i < _players.size(); i++) {
            if (_players[i] != null) {
                filled += 1;
            }
        }
        return filled;
    }

    // True when all three positions are filled.
    function isComplete() as Boolean {
        return count() == _players.size();
    }

    // The positions for storage: a player's data, or null.
    function toData() as Array<Dictionary or Null> {
        var data = [] as Array<Dictionary or Null>;
        for (var i = 0; i < _players.size(); i++) {
            var player = _players[i];
            data.add(player == null ? null : player.toData());
        }
        return data;
    }

    // Reads toData(); positions that are missing or cannot be read stay
    // empty.
    static function fromData(data as Object or Null) as Lineup {
        var lineup = new Lineup();
        if (!(data instanceof Array)) {
            return lineup;
        }
        var list = data as Array;
        for (var i = 0; i < list.size() && i < 3; i++) {
            var player = WatchPlayer.fromData(list[i] as Object or Null);
            if (player != null) {
                lineup.choose(i, player);
            }
        }
        return lineup;
    }
}
