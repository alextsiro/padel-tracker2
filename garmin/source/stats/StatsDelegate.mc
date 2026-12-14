import Toybox.Lang;
import Toybox.WatchUi;

// Input on the Leaderboard and My stats screens: back leaves, select opens
// Link watch while unlinked or loads again after a failure, and up/down
// (or swipes) scroll the leaderboard.
class StatsDelegate extends WatchUi.BehaviorDelegate {

    private var _view as StatsView;
    private var _onExit as Method or Null;

    // `onExit` is passed to the Link watch screen (the main menu uses it to
    // switch between "Link watch" and "Unlink").
    function initialize(view as StatsView, onExit as Method or Null) {
        BehaviorDelegate.initialize();
        _view = view;
        _onExit = onExit;
    }

    function onBack() as Boolean {
        _view.controller.cancel();
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        return true;
    }

    function onSelect() as Boolean {
        var controller = _view.controller;
        if (controller.flow.state == StatsState.UNPAIRED) {
            new LinkWatchScreen(_onExit).open();
        } else if (controller.flow.canRetry()) {
            controller.start();
        }
        return true;
    }

    function onNextPage() as Boolean {
        _view.scroll(1);
        return true;
    }

    function onPreviousPage() as Boolean {
        _view.scroll(-1);
        return true;
    }
}
