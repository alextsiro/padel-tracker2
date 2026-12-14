import Toybox.Lang;
import Toybox.WatchUi;

// Input on the Sync screen: Send now opens the sync screen; a queued match
// opens its menu (Change players for a refused one of the linked account,
// Discard). Back returns to the main menu.
class QueueMenuDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :send) {
            SyncScreens.openSync();
            return;
        }
        if (id instanceof String) {
            var entry = MatchQueue.find(id as String);
            if (entry != null) {
                var correctable = entry.canChangePlayers(TokenStore.userId(), TokenStore.username());
                WatchUi.pushView(new QueueEntryMenu(correctable), new QueueEntryDelegate(id as String),
                    WatchUi.SLIDE_LEFT);
            }
        }
    }
}
