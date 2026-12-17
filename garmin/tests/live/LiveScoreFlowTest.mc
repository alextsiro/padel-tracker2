import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for LiveScoreFlow, the states of the live score screen
// (#194).

(:test)
function liveScoreFlowStartsOnlyWhenLinkedWithAServer(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    Test.assertEqual(flow.state, LiveScoreState.IDLE);
    Test.assert(!flow.isPolling());
    Test.assert(!flow.start("https://padel.example.com", false));
    Test.assertEqual(flow.state, LiveScoreState.UNPAIRED);
    Test.assert(!flow.start(null, true));
    Test.assertEqual(flow.state, LiveScoreState.NO_SERVER);
    Test.assert(!flow.isPolling());
    Test.assert(flow.start("https://padel.example.com", true));
    Test.assertEqual(flow.state, LiveScoreState.LOADING);
    Test.assert(flow.isPolling());
    return true;
}

(:test)
function liveScoreFlowShowsTheScoreAndKeepsItWhenTheConnectionDrops(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    // No connection before any score: connection lost, still asking.
    flow.onResponse(new ApiResult(-104, null));
    Test.assertEqual(flow.state, LiveScoreState.OFFLINE);
    Test.assert(flow.score == null);
    Test.assert(flow.isPolling());
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    Test.assertEqual(flow.state, LiveScoreState.LIVE);
    Test.assert((flow.score as LiveScore).points[MatchTeam.US].equals("40"));
    // Connection lost: the last score stays, marked as not current.
    flow.onResponse(new ApiResult(-300, null));
    Test.assertEqual(flow.state, LiveScoreState.OFFLINE);
    Test.assert((flow.score as LiveScore).points[MatchTeam.US].equals("40"));
    Test.assert(flow.isPolling());
    // Recovery.
    var next = LiveScoreFixtures.with("points", ["0", "0"]);
    flow.onResponse(new ApiResult(200, next));
    Test.assertEqual(flow.state, LiveScoreState.LIVE);
    Test.assert((flow.score as LiveScore).points[MatchTeam.US].equals("0"));
    // A server error and an unreadable body count as connection lost too.
    flow.onResponse(new ApiResult(500, {"error" => "Internal server error"}));
    Test.assertEqual(flow.state, LiveScoreState.OFFLINE);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.with("server", 0)));
    Test.assertEqual(flow.state, LiveScoreState.OFFLINE);
    Test.assert((flow.score as LiveScore).points[MatchTeam.US].equals("0"));
    return true;
}

(:test)
function liveScoreFlowStopsWhenTheMatchIsFinished(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.finished(2)));
    Test.assertEqual(flow.state, LiveScoreState.FINISHED);
    Test.assert(!flow.isPolling());
    Test.assert((flow.score as LiveScore).winner() == MatchTeam.THEM);
    // A late answer changes nothing.
    flow.onResponse(new ApiResult(404, {"error" => "Live match not found"}));
    Test.assertEqual(flow.state, LiveScoreState.FINISHED);
    return true;
}

// A match stopped with End match (#212) is sent as finished with the score
// as it stood: Final score, no more polling, and with level sets no winner
// (neither "You won" nor "They won").
(:test)
function liveScoreFlowStopsWhenTheMatchWasEndedEarly(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    Test.assert(flow.isPolling());
    var ended = LiveScoreFixtures.with("sets", [1, 1]);
    ended.put("finished", true);
    flow.onResponse(new ApiResult(200, ended));
    Test.assertEqual(flow.state, LiveScoreState.FINISHED);
    Test.assert(!flow.isPolling());
    var score = flow.score as LiveScore;
    Test.assert(score.winner() == null);
    Test.assertEqual(score.sets[MatchTeam.US], 1);
    Test.assertEqual(score.sets[MatchTeam.THEM], 1);
    Test.assertEqual(score.games[MatchTeam.US], 3);
    return true;
}

(:test)
function liveScoreFlowStopsWhenTheMatchHasEnded(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    flow.onResponse(new ApiResult(404, {"error" => "Live match not found"}));
    Test.assertEqual(flow.state, LiveScoreState.ENDED);
    Test.assert(!flow.isPolling());
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    Test.assertEqual(flow.state, LiveScoreState.ENDED);
    return true;
}

(:test)
function liveScoreFlowForgetsTheScoreOnA401(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    flow.onResponse(new ApiResult(401, {"error" => "Unauthorized"}));
    Test.assertEqual(flow.state, LiveScoreState.UNPAIRED);
    Test.assert(flow.score == null);
    Test.assert(!flow.isPolling());
    return true;
}

(:test)
function liveScoreFlowIgnoresAnswersOnceClosed(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    flow.close();
    Test.assertEqual(flow.state, LiveScoreState.CLOSED);
    Test.assert(!flow.isPolling());
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    flow.onUnlinked();
    Test.assertEqual(flow.state, LiveScoreState.CLOSED);
    Test.assert(flow.score == null);
    return true;
}

(:test)
function liveScoreFlowMarksAKeptScoreNotCurrentOnRestart(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    flow.close();
    Test.assert(flow.start("https://padel.example.com", true));
    Test.assertEqual(flow.state, LiveScoreState.OFFLINE);
    Test.assert(flow.score != null);
    return true;
}

(:test)
function liveScoreFlowResumesOnlyWhileAsking(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    // Nothing read yet: still loading.
    Test.assert(flow.resume());
    Test.assertEqual(flow.state, LiveScoreState.LOADING);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    Test.assert(flow.resume());
    Test.assertEqual(flow.state, LiveScoreState.OFFLINE);
    Test.assert(flow.score != null);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.finished(1)));
    Test.assert(!flow.resume());
    Test.assertEqual(flow.state, LiveScoreState.FINISHED);
    var ended = new LiveScoreFlow();
    ended.start("https://padel.example.com", true);
    ended.onResponse(new ApiResult(404, null));
    Test.assert(!ended.resume());
    Test.assertEqual(ended.state, LiveScoreState.ENDED);
    return true;
}

(:test)
function liveScoreFlowShowsNoServerWhenTheServerWasClearedWhileAsking(logger as Test.Logger) as Boolean {
    var flow = new LiveScoreFlow();
    flow.start("https://padel.example.com", true);
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.body(1)));
    Test.assertEqual(flow.state, LiveScoreState.LIVE);
    flow.onNoServer();
    // Not live any more and not asking; the score is kept for a restart.
    Test.assertEqual(flow.state, LiveScoreState.NO_SERVER);
    Test.assert(!flow.isPolling());
    Test.assert(flow.score != null);
    Test.assert(flow.start("https://padel.example.com", true));
    Test.assertEqual(flow.state, LiveScoreState.OFFLINE);
    // A finished, ended or closed flow stays as it is.
    flow.onResponse(new ApiResult(200, LiveScoreFixtures.finished(1)));
    flow.onNoServer();
    Test.assertEqual(flow.state, LiveScoreState.FINISHED);
    var ended = new LiveScoreFlow();
    ended.start("https://padel.example.com", true);
    ended.onResponse(new ApiResult(404, null));
    ended.onNoServer();
    Test.assertEqual(ended.state, LiveScoreState.ENDED);
    ended.close();
    ended.onNoServer();
    Test.assertEqual(ended.state, LiveScoreState.CLOSED);
    return true;
}
