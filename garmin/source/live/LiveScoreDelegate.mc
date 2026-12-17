import Toybox.Lang;
import Toybox.WatchUi;

// Input on the read-only live score screen (#194). Only BACK does
// something: it closes the screen (stopping the timer and any request) and
// returns to the main menu. UP, DOWN, START, MENU, taps and long touches are
// taken and ignored, so nothing on this screen can score or send anything.
class LiveScoreDelegate extends WatchUi.BehaviorDelegate {

    private var _view as LiveScoreView;

    function initialize(view as LiveScoreView) {
        BehaviorDelegate.initialize();
        _view = view;
    }

    function onBack() as Boolean {
        _view.close();
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        return true;
    }

    function onSelect() as Boolean {
        return true;
    }

    function onMenu() as Boolean {
        return true;
    }

    function onNextPage() as Boolean {
        return true;
    }

    function onPreviousPage() as Boolean {
        return true;
    }

    function onTap(clickEvent as WatchUi.ClickEvent) as Boolean {
        return true;
    }

    function onHold(clickEvent as WatchUi.ClickEvent) as Boolean {
        return true;
    }
}
