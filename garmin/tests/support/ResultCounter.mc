import Toybox.Lang;

// Counts calls to `onResult`, for checking that a response callback ran.
(:test)
class ResultCounter {

    var calls as Number;

    function initialize() {
        calls = 0;
    }

    function onResult(result as ApiResult) as Void {
        calls += 1;
    }
}
