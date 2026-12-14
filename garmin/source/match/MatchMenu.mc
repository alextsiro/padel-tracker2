import Toybox.Lang;
import Toybox.WatchUi;

// The menu opened from the match screen: Undo, End match (while playing),
// Leave (keeps the match for later) and Discard.
class MatchMenu extends WatchUi.Menu2 {

    function initialize(playing as Boolean) {
        Menu2.initialize({:title => Rez.Strings.MatchMenuTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.MatchUndo, null, :undo, null));
        if (playing) {
            addItem(new WatchUi.MenuItem(Rez.Strings.MatchEnd, null, :end, null));
        }
        addItem(new WatchUi.MenuItem(Rez.Strings.MatchLeave, Rez.Strings.MatchLeaveHint, :leave, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MatchDiscard, null, :discard, null));
    }
}
