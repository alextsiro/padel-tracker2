import Toybox.Lang;

// Records the close and pop actions of a LiveScoreExit in order (#210).
// When `controller` is set, close() cancels it like LiveScoreView.close(),
// and pop() records the controller's state when the screen would be
// removed.
(:test)
class ExitRecorder {

    var events as Array<String>;
    var controller as LiveScoreController or Null;
    // The controller's flow state and polling when pop() ran, or null.
    var stateAtPop as Number or Null;
    var pollingAtPop as Boolean;

    function initialize() {
        events = [] as Array<String>;
        controller = null;
        stateAtPop = null;
        pollingAtPop = false;
    }

    function close() as Void {
        events.add("close");
        var target = controller;
        if (target != null) {
            target.cancel();
        }
    }

    function pop() as Void {
        events.add("pop");
        var target = controller;
        if (target != null) {
            stateAtPop = target.flow.state;
            pollingAtPop = target.isPolling();
        }
    }
}
