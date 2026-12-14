import Toybox.Lang;
import Toybox.WatchUi;

// Shown when the app starts with a match stored: Resume or Discard.
class ResumeMenu extends WatchUi.Menu2 {

    function initialize() {
        Menu2.initialize({:title => Rez.Strings.ResumeTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.ResumeResume, null, :resume, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MatchDiscard, null, :discard, null));
    }
}
