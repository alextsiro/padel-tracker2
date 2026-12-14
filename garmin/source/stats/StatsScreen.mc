import Toybox.Lang;
import Toybox.WatchUi;

// Opens the Leaderboard or the My stats screen.
class StatsScreen {

    private var _onExit as Method or Null;

    // `onExit` is called with no arguments when a Link watch screen opened
    // from here closes.
    function initialize(onExit as Method or Null) {
        _onExit = onExit;
    }

    function openLeaderboard() as Void {
        var view = new LeaderboardView(_onExit);
        WatchUi.pushView(view, new StatsDelegate(view, _onExit), WatchUi.SLIDE_LEFT);
    }

    function openMyStats() as Void {
        var view = new MyStatsView(_onExit);
        WatchUi.pushView(view, new StatsDelegate(view, _onExit), WatchUi.SLIDE_LEFT);
    }
}
