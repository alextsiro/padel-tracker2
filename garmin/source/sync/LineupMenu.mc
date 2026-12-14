import Toybox.Lang;
import Toybox.WatchUi;

// The Players screen: Partner, Opponent 1 and Opponent 2, each showing the
// picked player (or "Choose"), then Save match.
class LineupMenu extends WatchUi.Menu2 {

    function initialize(lineup as Lineup) {
        Menu2.initialize({:title => Rez.Strings.LineupTitle});
        for (var i = 0; i < 3; i++) {
            addItem(playerItem(lineup, i));
        }
        addItem(saveItem(lineup));
    }

    // Shows the picked players.
    function refresh(lineup as Lineup) as Void {
        for (var i = 0; i < 3; i++) {
            updateItem(playerItem(lineup, i), i);
        }
        updateItem(saveItem(lineup), 3);
    }

    private function playerItem(lineup as Lineup, position as Number) as WatchUi.MenuItem {
        var labels = [Rez.Strings.LineupPartner, Rez.Strings.LineupOpponent1, Rez.Strings.LineupOpponent2] as Array<ResourceId>;
        var player = lineup.get(position);
        var value = player == null ? WatchUi.loadResource(Rez.Strings.LineupChoose) as String : player.name;
        return new WatchUi.MenuItem(labels[position], value, position, null);
    }

    private function saveItem(lineup as Lineup) as WatchUi.MenuItem {
        var hint = lineup.isComplete() ? null : Rez.Strings.LineupIncomplete;
        return new WatchUi.MenuItem(Rez.Strings.LineupSave, hint, :save, null);
    }
}
