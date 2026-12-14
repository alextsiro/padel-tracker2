import Toybox.Lang;
import Toybox.WatchUi;

// Input on the menu of one queued match. Change players (refused matches of
// the linked account only) replaces this menu
// with the Players screen of the match (Save match sends it again); Discard
// removes it from the queue and returns to the Sync list.
class QueueEntryDelegate extends WatchUi.Menu2InputDelegate {

    private var _key as String;

    function initialize(key as String) {
        Menu2InputDelegate.initialize();
        _key = key;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        var entry = MatchQueue.find(_key);
        if (id == :players && entry != null
                && entry.canChangePlayers(TokenStore.userId(), TokenStore.username())) {
            SyncScreens.showLineup(entry, null);
            return;
        }
        if (id == :discard) {
            MatchQueue.remove(_key);
        }
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}
