import Toybox.Lang;
import Toybox.WatchUi;

// Handles a selection in the main menu. Every entry opens the placeholder
// screen for now; the back button returns to the menu.
class MainMenuDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        WatchUi.pushView(new PlaceholderView(), new WatchUi.BehaviorDelegate(), WatchUi.SLIDE_LEFT);
    }
}
