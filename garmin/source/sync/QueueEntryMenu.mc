import Toybox.Lang;
import Toybox.WatchUi;

// The menu of one queued match: Change players (then send it again), only
// for a match the server refused, and Discard. A waiting match may already
// be recorded (its answer lost), and a resend would then keep the old
// players while saying "Saved".
class QueueEntryMenu extends WatchUi.Menu2 {

    function initialize(refused as Boolean) {
        Menu2.initialize({:title => Rez.Strings.QueueTitle});
        if (refused) {
            addItem(new WatchUi.MenuItem(Rez.Strings.QueueChangePlayers, null, :players, null));
        }
        addItem(new WatchUi.MenuItem(Rez.Strings.MatchDiscard, null, :discard, null));
    }
}
