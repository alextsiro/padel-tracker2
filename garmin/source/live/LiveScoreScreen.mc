import Toybox.Lang;
import Toybox.WatchUi;

// Opens the read-only live score screen (#194) from the main menu's Live
// match entry, and returns to the main menu on a 401: its
// `method(:onUnauthorized)` is the ApiClient's 401 handler, called after the
// ApiClient forgot the account (Session.forget()). The main menu then shows
// Link watch.
class LiveScoreScreen {

    // The view's close() (LiveScoreView.close()).
    private var _close as Method;

    // `close` closes the view (stops its controller) and takes no
    // arguments.
    function initialize(close as Method) {
        _close = close;
    }

    // Pushes the live score of `entry` over the main menu.
    static function open(entry as LiveMatchEntry) as Void {
        var view = new LiveScoreView(entry.id);
        WatchUi.pushView(view, new LiveScoreDelegate(view), WatchUi.SLIDE_LEFT);
    }

    // Closes the view, then pops the screen (LiveScoreExit, #210), so the
    // view-controller cycle is broken even if `onHide` ran inside
    // `popView`. The ApiClient drops this handler when the screen closes
    // or is hidden, so it only runs while the screen shows.
    function onUnauthorized() as Void {
        new LiveScoreExit(_close, method(:pop)).onUnauthorized();
    }

    // Removes the live score screen.
    function pop() as Void {
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}
