import Toybox.Lang;
import Toybox.WatchUi;

// Handles a selection in the main menu. "New match" opens the match setup,
// "Link watch" opens the pairing screen and "Unlink" forgets the token;
// Leaderboard and My stats open their screens. The back button returns to
// the menu.
class MainMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _menu as MainMenu;

    function initialize(menu as MainMenu) {
        Menu2InputDelegate.initialize();
        _menu = menu;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        if (item.getId() == :newMatch) {
            var setup = new MatchSetup();
            var setupMenu = new MatchSetupMenu(setup);
            WatchUi.pushView(setupMenu, new MatchSetupDelegate(setupMenu, setup), WatchUi.SLIDE_LEFT);
            return;
        }
        if (item.getId() == :account) {
            if (TokenStore.isPaired()) {
                TokenStore.clear();
                SummaryCache.clear();
                _menu.refresh();
            } else {
                new LinkWatchScreen(_menu.method(:refresh)).open();
            }
            return;
        }
        if (item.getId() == :leaderboard) {
            new StatsScreen(_menu.method(:refresh)).openLeaderboard();
            return;
        }
        if (item.getId() == :myStats) {
            new StatsScreen(_menu.method(:refresh)).openMyStats();
            return;
        }
        WatchUi.pushView(new PlaceholderView(), new WatchUi.BehaviorDelegate(), WatchUi.SLIDE_LEFT);
    }
}
