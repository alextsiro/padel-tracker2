import Toybox.Lang;
import Toybox.WatchUi;

// Input on the Players screen opened from New match setup on a linked
// watch (#191). A position opens the player picker; Start begins the match
// with the players chosen so far (the missing ones are asked at Save). Back
// returns to the setup, keeping the players.
class SetupLineupDelegate extends WatchUi.Menu2InputDelegate {

    private var _menu as LineupMenu;
    private var _setup as MatchSetup;
    // Refreshes the cached player list; cancelled when this screen closes.
    private var _loader as PlayerListLoader;

    function initialize(menu as LineupMenu, setup as MatchSetup, loader as PlayerListLoader) {
        Menu2InputDelegate.initialize();
        _menu = menu;
        _setup = setup;
        _loader = loader;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :start) {
            _loader.cancel();
            MatchScreens.replaceWith(MatchController.start(_setup));
        } else if (id instanceof Number) {
            SyncScreens.openPicker(_setup.lineup as Lineup, id as Number, _menu);
        }
    }

    function onBack() as Void {
        _loader.cancel();
        MatchScreens.showSetup(_setup);
    }
}
