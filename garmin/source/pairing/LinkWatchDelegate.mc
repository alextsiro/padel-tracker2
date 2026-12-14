import Toybox.Lang;
import Toybox.WatchUi;

// Input on the Link watch screen: back cancels pairing and leaves; select
// starts again after it failed, or leaves once linked.
class LinkWatchDelegate extends WatchUi.BehaviorDelegate {

    private var _controller as PairingController;
    private var _onExit as Method or Null;

    // `onExit` is called with no arguments when the screen closes (the main
    // menu uses it to switch between "Link watch" and "Unlink").
    function initialize(controller as PairingController, onExit as Method or Null) {
        BehaviorDelegate.initialize();
        _controller = controller;
        _onExit = onExit;
    }

    function onBack() as Boolean {
        _controller.cancel();
        var onExit = _onExit;
        if (onExit != null) {
            onExit.invoke();
        }
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        return true;
    }

    function onSelect() as Boolean {
        var flow = _controller.flow;
        if (flow.state == PairingState.LINKED) {
            return onBack();
        }
        if (flow.canRetry()) {
            _controller.start();
        }
        return true;
    }
}
