import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Input on the match menu. Undo and End match return to the match screen;
// Leave returns to the main menu and keeps the match stored, so it can be
// resumed; Discard throws the match away and returns to the main menu. Back
// closes the menu.
class MatchMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _controller as MatchController;

    function initialize(controller as MatchController) {
        Menu2InputDelegate.initialize();
        _controller = controller;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :discard || id == :leave) {
            if (id == :discard) {
                _controller.discard();
            } else {
                _controller.leave();
            }
            // Close the menu and the match screen.
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            WatchUi.popView(WatchUi.SLIDE_RIGHT);
            return;
        }
        if (id == :undo) {
            _controller.undo();
        } else if (id == :end && _controller.endMatch(System.getTimer())) {
            MatchFeedback.vibrate(MatchEvent.MATCH);
        }
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}
