import Toybox.Lang;
import Toybox.WatchUi;

// The first screen: one entry per feature. The fourth entry is
// "Link watch" while the watch is not paired and "Unlink" once it is.
// "Sync (n)" follows while matches wait to be sent or corrected.
// "Live match" (#193) comes first while the linked user plays in a match
// scored on another watch; positions come from MenuLayout.
class MainMenu extends WatchUi.Menu2 {

    private var _hasSync as Boolean;
    // The Live match entry shown, or null.
    private var _live as LiveMatchEntry or Null;
    // Position of the entry with the focus, as far as the menu knows:
    // Menu2 cannot tell, so it is the first entry until an entry is selected
    // (noteSelected()), and it follows Live match coming or going. Scrolling
    // without selecting is not seen.
    private var _focus as Number;

    // Sends queued matches while the menu shows (SyncScreens.syncInBackground).
    // Cancelled when an entry is selected and in onHide().
    var background as BackgroundSync;

    // Asks GET /api/watch/live each time the menu shows, for the Live match
    // entry. Cancelled when an entry is selected and in onHide(), like
    // `background`.
    var live as LiveMatchLoader;

    function initialize() {
        Menu2.initialize({:title => Rez.Strings.MenuTitle});
        _hasSync = false;
        _live = null;
        _focus = 0;
        background = new BackgroundSync();
        live = new LiveMatchLoader();
        addFixedItems();
        refreshSync();
    }

    // Shows the current entries again when returning to the menu (after
    // saving a match or using Sync), and asks again for a live match.
    function onShow() as Void {
        Menu2.onShow();
        loadLive();
        refresh();
    }

    // Another screen opens over the menu (a match, stats, Link watch, Sync)
    // or the app leaves it: stop the background sync and the live match
    // request, so a late 401 cannot switch that screen to Link watch and a
    // late answer cannot change the menu. Selecting an entry has already
    // stopped them (MainMenuDelegate.onSelect()); this is a second line of
    // defence, for example when the app leaves the menu, and cancelling
    // twice does nothing.
    function onHide() as Void {
        background.cancel();
        live.cancel();
        Menu2.onHide();
    }

    // Shows "Live match" to match the last answer of GET /api/watch/live
    // (none while unlinked), "Link watch" or "Unlink" to match the stored
    // token, and "Sync (n)" to match the queue.
    function refresh() as Void {
        refreshLive();
        updateItem(accountItem(), MenuLayout.accountIndex(_live != null));
        refreshSync();
    }

    // An entry was selected (MainMenuDelegate.onSelect()): it has the focus
    // when the menu shows again.
    function noteSelected(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id != null) {
            var index = findItemById(id);
            if (index >= 0) {
                _focus = index;
            }
        }
    }

    // Asks for the live matches. A 401 forgets the account (ApiClient) and
    // refreshes the menu, which then shows Link watch; it opens no screen,
    // since the background sync's client already does that.
    private function loadLive() as Void {
        var server = ServerConfig.serverUrl();
        var client = null as ApiClient or Null;
        if (server != null) {
            client = new ApiClient(server, null);
        }
        live.start(client, method(:refresh));
    }

    private function refreshLive() as Void {
        var entry = live.entry();
        var shown = _live;
        if (entry == null) {
            if (shown != null) {
                deleteItem(MenuLayout.LIVE_INDEX);
                _live = null;
                keepFocus(true, false);
            }
            return;
        }
        if (shown != null) {
            _live = entry;
            updateItem(liveItem(entry), MenuLayout.LIVE_INDEX);
            return;
        }
        // Menu2 can only append: add Live match and the other entries after
        // the old ones, then delete the old ones, so the menu is never empty.
        var old = MenuLayout.size(false, _hasSync);
        addItem(liveItem(entry));
        addFixedItems();
        var count = MatchQueue.count();
        if (_hasSync && count > 0) {
            addItem(syncItem(count));
        }
        for (var i = 0; i < old; i++) {
            deleteItem(0);
        }
        _hasSync = _hasSync && count > 0;
        _live = entry;
        keepFocus(false, true);
    }

    // Live match came or went: puts the focus back on the entry that had it.
    private function keepFocus(hadLive as Boolean, hasLive as Boolean) as Void {
        _focus = MenuLayout.clampFocus(MenuLayout.moveFocus(_focus, hadLive, hasLive), hasLive, _hasSync);
        setFocus(_focus);
    }

    private function refreshSync() as Void {
        var index = MenuLayout.syncIndex(_live != null);
        var count = MatchQueue.count();
        if (count == 0) {
            if (_hasSync) {
                deleteItem(index);
                _hasSync = false;
                // Sync (n) may have had the focus.
                _focus = MenuLayout.clampFocus(_focus, _live != null, false);
            }
            return;
        }
        var item = syncItem(count);
        if (_hasSync) {
            updateItem(item, index);
        } else {
            addItem(item);
            _hasSync = true;
        }
    }

    private function syncItem(count as Number) as WatchUi.MenuItem {
        var label = Lang.format(WatchUi.loadResource(Rez.Strings.MenuSync) as String, [count]);
        return new WatchUi.MenuItem(label, null, :sync, null);
    }

    private function addFixedItems() as Void {
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuNewMatch, null, :newMatch, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuLeaderboard, null, :leaderboard, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuMyStats, null, :myStats, null));
        addItem(accountItem());
    }

    // The entry's id is the LiveMatchEntry, so selecting it knows the match.
    private function liveItem(entry as LiveMatchEntry) as WatchUi.MenuItem {
        return new WatchUi.MenuItem(Rez.Strings.MenuLiveMatch, entry.scorer, entry, null);
    }

    private function accountItem() as WatchUi.MenuItem {
        var label = TokenStore.isPaired() ? Rez.Strings.MenuUnlink : Rez.Strings.MenuLinkWatch;
        return new WatchUi.MenuItem(label, null, :account, null);
    }
}
