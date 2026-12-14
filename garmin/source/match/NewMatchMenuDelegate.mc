import Toybox.Lang;
import Toybox.WatchUi;

// Input on the prompt that "New match" shows while a match is stored.
// Resume replaces the prompt with the match screen; "Discard, start new"
// replaces the prompt with the New match setup, and the stored match is
// replaced only when Start is pressed there (Back on the setup keeps it).
// Back (the Menu2 default) closes the prompt and keeps the match.
class NewMatchMenuDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :resume) {
            var stored = MatchController.resume();
            if (stored != null) {
                MatchScreens.replaceWith(stored);
                return;
            }
        }
        MatchScreens.replaceWithSetup();
    }
}
