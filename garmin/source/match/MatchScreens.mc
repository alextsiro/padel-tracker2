import Toybox.Lang;
import Toybox.WatchUi;

// Opens the match screens. The view stack while playing is the main menu
// with the match screen on top, so leaving the match screen returns to the
// main menu.
module MatchScreens {

    // Pushes the match screen for `controller`.
    function open(controller as MatchController) as Void {
        controller.screenOpened();
        WatchUi.pushView(new MatchView(controller), new MatchDelegate(controller), WatchUi.SLIDE_LEFT);
    }

    // What "New match" in the main menu opens: the New match setup, or a
    // prompt (Resume or Discard) when a match is stored, so a stored match
    // is never overwritten without asking.
    function openNewMatch() as Void {
        if (MatchController.hasStoredMatch()) {
            WatchUi.pushView(new NewMatchMenu(), new NewMatchMenuDelegate(), WatchUi.SLIDE_LEFT);
            return;
        }
        var setup = new MatchSetup();
        var setupMenu = new MatchSetupMenu(setup);
        WatchUi.pushView(setupMenu, new MatchSetupDelegate(setupMenu, setup), WatchUi.SLIDE_LEFT);
    }

    // Replaces the current screen (the prompt of openNewMatch) with the New
    // match setup.
    function replaceWithSetup() as Void {
        showSetup(new MatchSetup());
    }

    // Replaces the current screen (the prompt of openNewMatch, or Players
    // at setup) with the New match setup of `setup`.
    function showSetup(setup as MatchSetup) as Void {
        var setupMenu = new MatchSetupMenu(setup);
        WatchUi.switchToView(setupMenu, new MatchSetupDelegate(setupMenu, setup), WatchUi.SLIDE_LEFT);
    }

    // Replaces the New match setup with the Players screen of a linked
    // watch (#191), refreshing the cached player list meanwhile. Back
    // returns to the setup.
    function showPlayers(setup as MatchSetup) as Void {
        var loader = new PlayerListLoader(SyncScreens.client(null));
        loader.start();
        var menu = new LineupMenu(setup.lineup as Lineup, true);
        WatchUi.switchToView(menu, new SetupLineupDelegate(menu, setup, loader), WatchUi.SLIDE_LEFT);
    }

    // Replaces the current screen (the New match menu, the setup or Players)
    // with the match screen. Both open() and this publish the live score.
    function replaceWith(controller as MatchController) as Void {
        controller.screenOpened();
        WatchUi.switchToView(new MatchView(controller), new MatchDelegate(controller), WatchUi.SLIDE_LEFT);
    }

    // Replaces the current screen (the resume prompt) with the main menu,
    // and sends the queued matches in the background.
    function showMainMenu() as Void {
        var menu = new MainMenu();
        WatchUi.switchToView(menu, new MainMenuDelegate(menu), WatchUi.SLIDE_IMMEDIATE);
        SyncScreens.syncInBackground(menu);
    }
}
