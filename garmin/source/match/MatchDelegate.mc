import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Input on the match screen; MatchController does the work.
//
// While playing: UP or a tap on the top half gives the point to "Us", DOWN
// or a tap on the bottom half to "Them", BACK undoes the last point, START,
// MENU (long-press UP) or a long touch opens the match menu. Swipes are
// ignored so a swipe cannot score a point.
//
// On the result screen: START or a tap saves (a placeholder until #100),
// except in the first MatchTiming.RESULT_GUARD_MS after the match ended, so
// a quick second tap after the match point does not save it. BACK undoes
// the last point (or "End match") and returns to scoring, MENU or a long
// touch opens the match menu.
class MatchDelegate extends WatchUi.BehaviorDelegate {

    private var _controller as MatchController;

    function initialize(controller as MatchController) {
        BehaviorDelegate.initialize();
        _controller = controller;
    }

    // UP.
    function onPreviousPage() as Boolean {
        return score(MatchTeam.US);
    }

    // DOWN.
    function onNextPage() as Boolean {
        return score(MatchTeam.THEM);
    }

    function onTap(clickEvent as WatchUi.ClickEvent) as Boolean {
        if (_controller.isOver()) {
            return onSelect();
        }
        var y = clickEvent.getCoordinates()[1];
        var height = System.getDeviceSettings().screenHeight;
        return score(y < height / 2 ? MatchTeam.US : MatchTeam.THEM);
    }

    function onSwipe(swipeEvent as WatchUi.SwipeEvent) as Boolean {
        return true;
    }

    function onBack() as Boolean {
        if (_controller.undo()) {
            WatchUi.requestUpdate();
        }
        return true;
    }

    // START.
    function onSelect() as Boolean {
        if (_controller.isOver()) {
            if (_controller.canFinish(System.getTimer())) {
                _controller.finish();
                WatchUi.popView(WatchUi.SLIDE_RIGHT);
            }
            return true;
        }
        return openMenu();
    }

    // Long-press UP.
    function onMenu() as Boolean {
        return openMenu();
    }

    function onHold(clickEvent as WatchUi.ClickEvent) as Boolean {
        return openMenu();
    }

    private function score(team as Number) as Boolean {
        var event = _controller.pointFor(team, System.getTimer());
        MatchFeedback.vibrate(event);
        WatchUi.requestUpdate();
        return true;
    }

    private function openMenu() as Boolean {
        WatchUi.pushView(new MatchMenu(!_controller.isOver()), new MatchMenuDelegate(_controller), WatchUi.SLIDE_UP);
        return true;
    }
}
