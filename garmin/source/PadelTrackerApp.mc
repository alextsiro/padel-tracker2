import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

// Entry point of the watch app (see `entry` in manifest.xml).
class PadelTrackerApp extends Application.AppBase {

    function initialize() {
        AppBase.initialize();
    }

    // Starts on the main menu, or on the resume prompt when a match is
    // stored from an earlier session.
    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        var stored = MatchController.resume();
        if (stored != null) {
            return [new ResumeMenu(), new ResumeMenuDelegate(stored)];
        }
        var menu = new MainMenu();
        return [menu, new MainMenuDelegate(menu)];
    }
}
