import Toybox.Lang;

// Stands in for MainMenuDelegate.openEntry in tests: records each menu
// entry id it is asked to open, and whether the background sync was still
// running at that moment.
(:test)
class MenuOpenRecorder {

    var ids as Array<Object or Null>;
    // Opens that happened while the background sync was still running.
    var openedWhileRunning as Number;

    private var _background as BackgroundSync;

    function initialize(background as BackgroundSync) {
        _background = background;
        ids = [] as Array<Object or Null>;
        openedWhileRunning = 0;
    }

    function onOpen(id as Object or Null) as Void {
        ids.add(id);
        if (_background.isRunning()) {
            openedWhileRunning += 1;
        }
    }
}
