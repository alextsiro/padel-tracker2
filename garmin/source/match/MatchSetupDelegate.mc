import Toybox.Lang;
import Toybox.WatchUi;

// Input on the New match screen: selecting an option switches its value,
// Start begins the match. Back returns to the main menu. The screen opens
// only when no match is stored (MatchScreens.openNewMatch asks first), so
// Start never overwrites a stored match without asking.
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
