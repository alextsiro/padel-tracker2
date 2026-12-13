import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

// Entry point of the watch app (see `entry` in manifest.xml).
class PadelTrackerApp extends Application.AppBase {

    function initialize() {
        AppBase.initialize();
    }

    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        return [new MainMenu(), new MainMenuDelegate()]  // deliberately broken (missing semicolon)
    }
}
