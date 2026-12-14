import Toybox.Lang;
import Toybox.WatchUi;

// Handles a selection in the main menu. "New match" opens the match setup
// (or asks first when a match is stored),
// "Link watch" opens the pairing screen and "Unlink" asks for confirmation
// and then forgets the account (AccountUnlink.forget(), which calls
// Session.forget());
// Leaderboard and My stats open their screens, and "Sync (n)" the list of
// matches waiting to be sent. The back button returns to
// the menu.
class MainMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _menu as MainMenu;

    function initialize(menu as MainMenu) {
        Menu2InputDelegate.initialize();
        _menu = menu;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        if (item.getId() == :newMatch) {
            MatchScreens.openNewMatch();
            return;
        }
        if (item.getId() == :account) {
            if (TokenStore.isPaired()) {
                UnlinkConfirmationDelegate.open(_menu.method(:refresh));
            } else {
                new LinkWatchScreen(_menu.method(:refresh)).open();
            }
            return;
        }
        if (item.getId() == :sync) {
            WatchUi.pushView(new QueueMenu(), new QueueMenuDelegate(), WatchUi.SLIDE_LEFT);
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
        WatchUi.pushView(new PlaceholderView(Rez.Strings.ComingSoon), new WatchUi.BehaviorDelegate(), WatchUi.SLIDE_LEFT);
    }
}
