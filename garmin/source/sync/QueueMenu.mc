import Toybox.Lang;
import Toybox.WatchUi;

// The Sync screen: Send now, then one entry per queued match ("2-1 vs Bea,
// Cy"), marked Waiting or with the server's reason for refusing it.
class QueueMenu extends WatchUi.Menu2 {

    // Queued matches listed after Send now.
    private var _listed as Number;

    function initialize() {
        Menu2.initialize({:title => Rez.Strings.QueueTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.QueueSendNow, null, :send, null));
        _listed = 0;
        refresh();
    }

    // Lists the queue again when the screen shows (after a sync or a
    // correction).
    function onShow() as Void {
        Menu2.onShow();
        refresh();
    }

    function refresh() as Void {
        for (var i = _listed; i > 0; i--) {
            deleteItem(i);
        }
        var entries = MatchQueue.all();
        var template = load(Rez.Strings.QueueEntry);
        var missing = load(Rez.Strings.LineupChoose);
        for (var i = 0; i < entries.size(); i++) {
            var entry = entries[i];
            var status = load(Rez.Strings.QueueWaiting);
            if (entry.isRefused()) {
                var error = entry.error;
                status = error == null ? load(Rez.Strings.QueueRefused) : error;
            }
            addItem(new WatchUi.MenuItem(SyncFormat.entryLabel(entry, template, missing), status, entry.key, null));
        }
        _listed = entries.size();
    }

    private function load(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }
}
