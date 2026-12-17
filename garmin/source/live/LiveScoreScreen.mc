import Toybox.Lang;
import Toybox.WatchUi;

// Opens the read-only live score screen (#194) from the main menu's Live
// match entry, and returns to the main menu on a 401: its
// `method(:onUnauthorized)` is the ApiClient's 401 handler, called after the
// ApiClient forgot the account (Session.forget()). The main menu then shows
// Link watch.
class LiveScoreScreen {

    function initialize() {
    }

    // Pushes the live score of `entry` over the main menu.
    static function open(entry as LiveMatchEntry) as Void {
        var view = new LiveScoreView(entry.id);
        WatchUi.pushView(view, new LiveScoreDelegate(view), WatchUi.SLIDE_LEFT);
    }

    // Closes the live score screen. The ApiClient drops this handler when
    // the screen closes, so it only runs while the screen shows.
    function onUnauthorized() as Void {
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}
