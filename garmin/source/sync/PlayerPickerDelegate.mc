import Toybox.Lang;
import Toybox.WatchUi;

// Input on the player picker: the selected player takes the position on
// the Players screen, which is shown again. Back leaves the position as it
// was.
class PlayerPickerDelegate extends WatchUi.Menu2InputDelegate {

    private var _players as Array<WatchPlayer>;
    private var _lineup as Lineup;
    private var _position as Number;
    private var _lineupMenu as LineupMenu;

    function initialize(players as Array<WatchPlayer>, lineup as Lineup, position as Number, lineupMenu as LineupMenu) {
        Menu2InputDelegate.initialize();
        _players = players;
        _lineup = lineup;
        _position = position;
        _lineupMenu = lineupMenu;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var index = item.getId();
        if (index instanceof Number && (index as Number) < _players.size()) {
            _lineup.choose(_position, _players[index as Number]);
            _lineupMenu.refresh(_lineup);
        }
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}
