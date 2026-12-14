import Toybox.Lang;
import Toybox.WatchUi;

// Lists the players to pick from: the cached player list, then the guests.
class PlayerPickerMenu extends WatchUi.Menu2 {

    function initialize(players as Array<WatchPlayer>) {
        Menu2.initialize({:title => Rez.Strings.PickerTitle});
        for (var i = 0; i < players.size(); i++) {
            addItem(new WatchUi.MenuItem(players[i].name, null, i, null));
        }
    }
}
