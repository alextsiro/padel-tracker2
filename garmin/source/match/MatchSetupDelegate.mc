import Toybox.Lang;
import Toybox.WatchUi;

// Input on the New match screen: selecting an option switches its value,
// Start begins the match. Back returns to the main menu. While a match is
// stored the screen opens only after "Discard, start new"
// (MatchScreens.openNewMatch asks first); Start then replaces that match.
class MatchSetupDelegate extends WatchUi.Menu2InputDelegate {

    private var _menu as MatchSetupMenu;
    private var _setup as MatchSetup;

    function initialize(menu as MatchSetupMenu, setup as MatchSetup) {
        Menu2InputDelegate.initialize();
        _menu = menu;
        _setup = setup;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :start) {
            MatchScreens.replaceWith(MatchController.start(_setup));
            return;
        }
        if (id == :decidingPoint) {
            _setup.toggleDecidingPoint();
        } else if (id == :sets) {
            _setup.toggleSets();
        } else if (id == :firstServe) {
            _setup.toggleFirstServer();
        }
        _menu.refresh(_setup);
        WatchUi.requestUpdate();
    }
}
