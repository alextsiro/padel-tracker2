import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for LiveScoreExit, the live score screen's 401 handler
// (#210): it closes the view before popping the screen, so the
// view-controller cycle is broken even if `onHide` ran inside `popView`.

(:test)
function liveScoreExitClosesBeforePopping(logger as Test.Logger) as Boolean {
    var recorder = new ExitRecorder();
    var exit = new LiveScoreExit(recorder.method(:close), recorder.method(:pop));
    exit.onUnauthorized();
    Test.assertEqual(recorder.events.size(), 2);
    Test.assert("close".equals(recorder.events[0]));
    Test.assert("pop".equals(recorder.events[1]));
    return true;
}

(:test)
function liveScoreExitStopsTheControllerBeforeTheScreenIsPoppedOnA401(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    var match = new StoredMatch();
    TokenStore.save("test-token", "ana");
    var recorder = new ExitRecorder();
    var exit = new LiveScoreExit(recorder.method(:close), recorder.method(:pop));
    var client = new DeferredApiClient(exit.method(:onUnauthorized));
    var changes = new CallCounter();
    var controller = new LiveScoreController(client, 9, changes.method(:onCall));
    recorder.controller = controller;
    controller.start();
    Test.assert(controller.isPolling());
    var drawn = changes.calls;
    client.onResponse(401, {"error" => "Unauthorized"});
    // The account is forgotten, then the view closes and only then the
    // screen is popped: the controller had already stopped.
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(recorder.events.size(), 2);
    Test.assert("close".equals(recorder.events[0]));
    Test.assert("pop".equals(recorder.events[1]));
    Test.assert(recorder.stateAtPop == LiveScoreState.CLOSED);
    Test.assert(!recorder.pollingAtPop);
    Test.assert(!controller.isRequesting());
    Test.assertEqual(changes.calls, drawn);
    // The client dropped the handler: a later 401 pops nothing again.
    TokenStore.save("test-token", "ana");
    client.send("/api/watch/live/9");
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assertEqual(recorder.events.size(), 2);
    Test.assertEqual(client.paths.size(), 2);
    recorder.controller = null;
    match.restore();
    summary.restore();
    data.restore();
    session.restore();
    return true;
}
