import Toybox.Lang;
import Toybox.WatchUi;

// Input on the sync screen: back or select closes it. Closing cancels the
// sync's callback to the view, so the two do not keep each other alive.
class SyncDelegate extends WatchUi.BehaviorDelegate {

    private var _view as SyncView;

    function initialize(view as SyncView) {
        BehaviorDelegate.initialize();
        _view = view;
    }

    function onBack() as Boolean {
        _view.sync.cancel();
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        return true;
    }

    function onSelect() as Boolean {
        return onBack();
    }
}
