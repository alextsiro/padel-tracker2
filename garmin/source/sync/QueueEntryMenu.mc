import Toybox.Lang;
import Toybox.WatchUi;

// The menu of one queued match: Change players (then send it again) or
// Discard it.
class QueueEntryMenu extends WatchUi.Menu2 {

    function initialize() {
        Menu2.initialize({:title => Rez.Strings.QueueTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.QueueChangePlayers, null, :players, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MatchDiscard, null, :discard, null));
    }
}
