import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

// Entry point of the watch app (see `entry` in manifest.xml).
class PadelTrackerApp extends Application.AppBase {

    function initialize() {
        AppBase.initialize();
    }

    // Starts on the main menu, or on the resume prompt when a match is
    // stored from an earlier session. On the first start after the update,
    // matches queued without an account are first bound to the account
    // still linked (MatchQueue.bindLegacyMatches()). On the main menu, queued matches are
    // sent in the background (after the resume prompt, MatchScreens does
    // it when it shows the main menu). Runs in the app only, never in the
    // glance, so it may use classes the glance does not load.
    (:typecheck(disableGlanceCheck))
    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        MatchQueue.bindLegacyMatches();
        var stored = MatchController.resume();
        if (stored != null) {
            return [new ResumeMenu(), new ResumeMenuDelegate(stored)];
        }
        var menu = new MainMenu();
        SyncScreens.syncInBackground(menu);
        return [menu, new MainMenuDelegate(menu)];
    }

    // Rank and points from the cached summary (#101), on devices with glances.
    (:glance)
    function getGlanceView() as [WatchUi.GlanceView] or [WatchUi.GlanceView, WatchUi.GlanceViewDelegate] or Null {
        return [new StatsGlanceView()];
    }
}
