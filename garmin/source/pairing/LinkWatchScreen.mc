import Toybox.Lang;
import Toybox.WatchUi;

// Opens the Link watch screen. Screens that call the API with a token pass
// `method(:onUnauthorized)` of one of these to their ApiClient, so a 401
// (the ApiClient has already cleared the token) returns to this screen.
class LinkWatchScreen {

    private var _onExit as Method or Null;

    // `onExit` is called with no arguments when the Link watch screen closes.
    function initialize(onExit as Method or Null) {
        _onExit = onExit;
    }

    // Pushes the Link watch screen on top of the current one.
    function open() as Void {
        var view = new LinkWatchView();
        WatchUi.pushView(view, new LinkWatchDelegate(view.controller, _onExit), WatchUi.SLIDE_LEFT);
    }

    // Replaces the current screen with the Link watch screen.
    function onUnauthorized() as Void {
        var view = new LinkWatchView();
        WatchUi.switchToView(view, new LinkWatchDelegate(view.controller, _onExit), WatchUi.SLIDE_IMMEDIATE);
    }
}
