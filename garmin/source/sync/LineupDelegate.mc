import Toybox.Lang;
import Toybox.WatchUi;

// Input on the Players screen. A position opens the player picker; Save
// match (once all three are picked) puts the match in MatchQueue and
// replaces this screen with the sync screen; when the queue is full it says
// so and keeps the match. Back returns to the result
// screen (a match being saved, still stored) or to the Sync list.
class LineupDelegate extends WatchUi.Menu2InputDelegate {

    private var _menu as LineupMenu;
    private var _entry as QueuedMatch;
    private var _controller as MatchController or Null;
    // Refreshes the cached player list; cancelled when this screen closes.
    private var _loader as PlayerListLoader;

    function initialize(menu as LineupMenu, entry as QueuedMatch, controller as MatchController or Null,
            loader as PlayerListLoader) {
        Menu2InputDelegate.initialize();
        _menu = menu;
        _entry = entry;
        _controller = controller;
        _loader = loader;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :save) {
            if (!_entry.lineup.isComplete()) {
                return;
            }
            _entry.retry();
            if (!MatchQueue.put(_entry)) {
                // The queue is full: keep the match (still stored, or still
                // queued) and this screen, and say to sync first.
                WatchUi.pushView(new PlaceholderView(Rez.Strings.SyncQueueFull), new WatchUi.BehaviorDelegate(),
                    WatchUi.SLIDE_UP);
                return;
            }
            _loader.cancel();
            var controller = _controller;
            if (controller != null) {
                controller.finish();
            }
            SyncScreens.showSync();
            return;
        }
        if (id instanceof Number) {
            var players = SyncFormat.candidates(PlayerCache.load(TokenStore.username()),
                WatchUi.loadResource(Rez.Strings.GuestName) as String);
            WatchUi.pushView(new PlayerPickerMenu(players),
                new PlayerPickerDelegate(players, _entry.lineup, id as Number, _menu), WatchUi.SLIDE_LEFT);
        }
    }

    function onBack() as Void {
        _loader.cancel();
        var controller = _controller;
        if (controller != null) {
            MatchScreens.replaceWith(controller);
            return;
        }
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}
