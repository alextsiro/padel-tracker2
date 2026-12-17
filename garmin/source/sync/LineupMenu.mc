import Toybox.Lang;
import Toybox.WatchUi;

// The Players screen: Partner, Opponent 1 and Opponent 2, each showing the
// picked player (or "Choose"), then Save match, or Start when the players
// are chosen at New match setup (`atSetup`, #191).
class LineupMenu extends WatchUi.Menu2 {

    private var _atSetup as Boolean;

    function initialize(lineup as Lineup, atSetup as Boolean) {
        Menu2.initialize({:title => Rez.Strings.LineupTitle});
        _atSetup = atSetup;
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
        if (_atSetup) {
            // Start always starts; before all 3 are chosen the rest are asked
            // at Save.
            return new WatchUi.MenuItem(Rez.Strings.SetupStart,
                lineup.isComplete() ? null : Rez.Strings.LineupStartLater, :start, null);
        }
        var hint = lineup.isComplete() ? null : Rez.Strings.LineupIncomplete;
        return new WatchUi.MenuItem(Rez.Strings.LineupSave, hint, :save, null);
    }
}
