import Toybox.Lang;
import Toybox.WatchUi;

// Input on the resume prompt. Resume opens the match screen over the main
// menu; Discard throws the match away. Back goes to the main menu and keeps
// the match, so the prompt shows again on the next start.
class ResumeMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _controller as MatchController;

    function initialize(controller as MatchController) {
        Menu2InputDelegate.initialize();
        _controller = controller;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :discard) {
            _controller.discard();
        }
        MatchScreens.showMainMenu();
        if (id == :resume) {
            MatchScreens.open(_controller);
        }
    }

    function onBack() as Void {
        MatchScreens.showMainMenu();
    }
}
