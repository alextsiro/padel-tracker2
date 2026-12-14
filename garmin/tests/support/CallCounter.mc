import Toybox.Lang;

// Counts calls to `onCall`, for checking that a handler was invoked.
(:test)
class CallCounter {

    var calls as Number;

    function initialize() {
        calls = 0;
    }

    function onCall() as Void {
        calls += 1;
    }
}
