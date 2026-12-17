import Toybox.Lang;
import Toybox.WatchUi;

// Opens the player and Sync screens and starts background syncs.
module SyncScreens {

    // An ApiClient for the configured server whose 401 handler shows Link
    // watch (`onExit` is called when that screen closes), or null when no
    // server is set.
    function client(onExit as Method or Null) as ApiClient or Null {
        var server = ServerConfig.serverUrl();
        if (server == null) {
            return null;
        }
        return new ApiClient(server, new LinkWatchScreen(onExit).method(:onUnauthorized));
    }

    // Save on the result screen: replaces the match screen with the Players
    // screen for the match of `controller`. The match stays stored until
    // the players are confirmed; back returns to the result screen.
    function openLineupForMatch(controller as MatchController) as Void {
        controller.screenClosed();
        showLineup(controller.toQueued(), controller);
    }

    // Replaces the current screen with the Players screen of `entry`.
    // `controller` is the match being saved, or null when correcting a
    // queued match. Refreshes the cached player list meanwhile.
    function showLineup(entry as QueuedMatch, controller as MatchController or Null) as Void {
        var loader = new PlayerListLoader(client(null));
        loader.start();
        var menu = new LineupMenu(entry.lineup, false);
        WatchUi.switchToView(menu, new LineupDelegate(menu, entry, controller, loader), WatchUi.SLIDE_LEFT);
    }

    // Pushes the player picker for `position` of `lineup`, shown on `menu`:
    // the cached players of the linked account, then the guests.
    function openPicker(lineup as Lineup, position as Number, menu as LineupMenu) as Void {
        var players = SyncFormat.candidates(PlayerCache.load(TokenStore.username()),
            WatchUi.loadResource(Rez.Strings.GuestName) as String);
        WatchUi.pushView(new PlayerPickerMenu(players),
            new PlayerPickerDelegate(players, lineup, position, menu), WatchUi.SLIDE_LEFT);
    }

    // Replaces the current screen with the sync screen, which sends the
    // queued matches and shows the outcome.
    function showSync() as Void {
        var view = new SyncView();
        WatchUi.switchToView(view, new SyncDelegate(view), WatchUi.SLIDE_LEFT);
    }

    // Pushes the sync screen.
    function openSync() as Void {
        var view = new SyncView();
        WatchUi.pushView(view, new SyncDelegate(view), WatchUi.SLIDE_LEFT);
    }

    // Sends the queued matches in the background while `menu` shows (when
    // the app starts, or when the resume prompt gives way to the menu). It
    // is cancelled when a menu entry is selected (MainMenuDelegate.onSelect())
    // and again when the menu is left (MainMenu.onHide()). Its refresh is
    // called as the queue changes and when a Link watch screen opened by a
    // 401 closes.
    function syncInBackground(menu as MainMenu) as Void {
        var onChange = menu.method(:refresh);
        menu.background.start(client(onChange), onChange);
    }
}
