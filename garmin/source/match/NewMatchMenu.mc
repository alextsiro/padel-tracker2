import Toybox.Lang;
import Toybox.WatchUi;

// Shown by "New match" while a match is stored: Resume it, or Discard it
// and set up a new one. Back keeps the match and returns to the main menu.
class NewMatchMenu extends WatchUi.Menu2 {

    function initialize() {
        Menu2.initialize({:title => Rez.Strings.ResumeTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.ResumeResume, null, :resume, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.NewMatchDiscard, null, :discard, null));
    }
}
