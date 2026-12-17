import Toybox.Lang;
import Toybox.WatchUi;

// Handles a selection in the main menu. "New match" opens the match setup
// (or asks first when a match is stored),
// "Link watch" opens the pairing screen and "Unlink" asks for confirmation
// and then forgets the account (AccountUnlink.forget(), which calls
// Session.forget());
// Leaderboard and My stats open their screens, "Sync (n)" the list of
// matches waiting to be sent, and "Live match" (#193) the live score of
// that match (a placeholder until #194). Every selection first stops the
// menu's live match request (LiveMatchLoader.cancel()) and background sync
// (BackgroundSync.cancelThenOpen()). The back button returns to the menu.
class MainMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _menu as MainMenu;

    function initialize(menu as MainMenu) {
        Menu2InputDelegate.initialize();
        _menu = menu;
    }

    // Stops the menu's live match request and background sync before any
    // screen opens, whether or not MainMenu.onHide() fires when a screen
    // opens over the native menu (#172), then opens the entry's screen
    // (openEntry).
    function onSelect(item as WatchUi.MenuItem) as Void {
        _menu.noteSelected(item);
        _menu.live.cancel();
        _menu.background.cancelThenOpen(method(:openEntry), item.getId());
    }

    // Opens the screen of the entry `id`. Only called through
    // BackgroundSync.cancelThenOpen(), after the background sync stopped.
    function openEntry(id as Object or Null) as Void {
        if (id instanceof LiveMatchEntry) {
            // The live score screen (#194) opens match `id.id`; until it
            // lands, a placeholder.
            WatchUi.pushView(new PlaceholderView(Rez.Strings.ComingSoon), new WatchUi.BehaviorDelegate(), WatchUi.SLIDE_LEFT);
            return;
        }
        if (id == :newMatch) {
            MatchScreens.openNewMatch();
            return;
        }
        if (id == :account) {
            if (TokenStore.isPaired()) {
                UnlinkConfirmationDelegate.open(_menu.method(:refresh));
            } else {
                new LinkWatchScreen(_menu.method(:refresh)).open();
            }
            return;
        }
        if (id == :sync) {
            WatchUi.pushView(new QueueMenu(), new QueueMenuDelegate(), WatchUi.SLIDE_LEFT);
            return;
        }
        if (id == :leaderboard) {
            new StatsScreen(_menu.method(:refresh)).openLeaderboard();
            return;
        }
        if (id == :myStats) {
            new StatsScreen(_menu.method(:refresh)).openMyStats();
            return;
        }
        WatchUi.pushView(new PlaceholderView(Rez.Strings.ComingSoon), new WatchUi.BehaviorDelegate(), WatchUi.SLIDE_LEFT);
    }
}
