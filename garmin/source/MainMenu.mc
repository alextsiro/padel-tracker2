import Toybox.Lang;
import Toybox.WatchUi;

// The first screen: one entry per feature. The fourth entry is
// "Link watch" while the watch is not paired and "Unlink" once it is.
// "Sync (n)" follows while matches wait to be sent or corrected.
class MainMenu extends WatchUi.Menu2 {

    // Position of the Link watch / Unlink entry, and of Sync (n).
    private const ACCOUNT_INDEX = 3;
    private const SYNC_INDEX = 4;

    private var _hasSync as Boolean;

    // Sends queued matches while the menu shows (SyncScreens.syncInBackground).
    // Cancelled when an entry is selected and in onHide().
    var background as BackgroundSync;

    function initialize() {
        Menu2.initialize({:title => Rez.Strings.MenuTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuNewMatch, null, :newMatch, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuLeaderboard, null, :leaderboard, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuMyStats, null, :myStats, null));
        addItem(accountItem());
        _hasSync = false;
        background = new BackgroundSync();
        refreshSync();
    }

    // Shows the current entries again when returning to the menu (after
    // saving a match or using Sync).
    function onShow() as Void {
        Menu2.onShow();
        refresh();
    }

    // Another screen opens over the menu (a match, stats, Link watch, Sync)
    // or the app leaves it: stop the background sync, so a late 401 cannot
    // switch that screen to Link watch. Selecting an entry has already
    // stopped it (MainMenuDelegate.onSelect()); this is a second line of
    // defence, for example when the app leaves the menu, and cancelling
    // twice does nothing.
    function onHide() as Void {
        background.cancel();
        Menu2.onHide();
    }

    // Shows "Link watch" or "Unlink" to match the stored token, and
    // "Sync (n)" to match the queue.
    function refresh() as Void {
        updateItem(accountItem(), ACCOUNT_INDEX);
        refreshSync();
    }

    private function refreshSync() as Void {
        var count = MatchQueue.count();
        if (count == 0) {
            if (_hasSync) {
                deleteItem(SYNC_INDEX);
                _hasSync = false;
            }
            return;
        }
        var label = Lang.format(WatchUi.loadResource(Rez.Strings.MenuSync) as String, [count]);
        var item = new WatchUi.MenuItem(label, null, :sync, null);
        if (_hasSync) {
            updateItem(item, SYNC_INDEX);
        } else {
            addItem(item);
            _hasSync = true;
        }
    }

    private function accountItem() as WatchUi.MenuItem {
        var label = TokenStore.isPaired() ? Rez.Strings.MenuUnlink : Rez.Strings.MenuLinkWatch;
        return new WatchUi.MenuItem(label, null, :account, null);
    }
}
