import Toybox.Lang;
import Toybox.WatchUi;

// Opens the match screens. The view stack while playing is the main menu
// with the match screen on top, so leaving the match screen returns to the
// main menu.
module MatchScreens {

    // Pushes the match screen for `controller`.
    function open(controller as MatchController) as Void {
        WatchUi.pushView(new MatchView(controller), new MatchDelegate(controller), WatchUi.SLIDE_LEFT);
    }

    // Replaces the current screen (the New match menu) with the match screen.
    function replaceWith(controller as MatchController) as Void {
        WatchUi.switchToView(new MatchView(controller), new MatchDelegate(controller), WatchUi.SLIDE_LEFT);
    }

    // Replaces the current screen (the resume prompt) with the main menu.
    function showMainMenu() as Void {
        var menu = new MainMenu();
        WatchUi.switchToView(menu, new MainMenuDelegate(menu), WatchUi.SLIDE_IMMEDIATE);
    }
}
