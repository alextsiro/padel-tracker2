import Toybox.Lang;
import Toybox.Test;

(:test)
function pairingFlowNeedsAServer(logger as Test.Logger) as Boolean {
    var flow = new PairingFlow();
    Test.assertEqual(flow.state, PairingState.IDLE);
    Test.assert(!flow.start(null));
    Test.assertEqual(flow.state, PairingState.NO_SERVER);
    Test.assert(!flow.isActive());
    return true;
}

(:test)
function pairingFlowRequestsACode(logger as Test.Logger) as Boolean {
    var flow = new PairingFlow();
    Test.assert(flow.start("https://padel.example.com"));
    Test.assertEqual(flow.state, PairingState.REQUESTING_CODE);
    Test.assert(flow.isActive());
    Test.assert(flow.tokenRequestBody() == null);
    return true;
}

(:test)
function pairingFlowShowsTheCodeAndPollsAtTheInterval(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    Test.assertEqual(flow.state, PairingState.WAITING);
    Test.assert("ABC234".equals(flow.userCode));
    Test.assert("ABC-234".equals(flow.displayCode()));
    Test.assert("/link".equals(flow.verificationPath));
    Test.assertEqual(flow.intervalSeconds, 7);
    Test.assertEqual(flow.pollDelayMs(), 7000);
    var body = flow.tokenRequestBody();
    Test.assert(body != null);
    Test.assert("secret-device-code".equals((body as Dictionary).get("device_code") as String));
    return true;
}

(:test)
function pairingFlowUsesDefaultsForAMissingIntervalOrPath(logger as Test.Logger) as Boolean {
    var flow = new PairingFlow();
    flow.start("https://padel.example.com");
    flow.onCodeResponse(new ApiResult(200, {"device_code" => "d", "user_code" => "XYZ", "interval" => 0}), 1000);
    Test.assertEqual(flow.state, PairingState.WAITING);
    Test.assertEqual(flow.intervalSeconds, 5);
    Test.assert("/link".equals(flow.verificationPath));
    // A code that is not 6 characters is shown as it is.
    Test.assert("XYZ".equals(flow.displayCode()));
    return true;
}

(:test)
function pairingFlowReportsNoConnectionForTheCode(logger as Test.Logger) as Boolean {
    var flow = new PairingFlow();
    flow.start("https://padel.example.com");
    flow.onCodeResponse(new ApiResult(-104, null), 1000);
    Test.assertEqual(flow.state, PairingState.NO_CONNECTION);
    Test.assert(flow.canRetry());
    return true;
}

(:test)
function pairingFlowReportsAnErrorForABadCodeResponse(logger as Test.Logger) as Boolean {
    var failed = new PairingFlow();
    failed.start("https://padel.example.com");
    failed.onCodeResponse(new ApiResult(500, {"error" => "Internal server error"}), 1000);
    Test.assertEqual(failed.state, PairingState.ERROR);

    var incomplete = new PairingFlow();
    incomplete.start("https://padel.example.com");
    incomplete.onCodeResponse(new ApiResult(200, {"user_code" => "ABC234"}), 1000);
    Test.assertEqual(incomplete.state, PairingState.ERROR);
    Test.assert(incomplete.canRetry());
    return true;
}

(:test)
function pairingFlowKeepsPollingWhilePending(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.onTokenResponse(new ApiResult(428, {"error" => "authorization_pending"}));
    Test.assertEqual(flow.state, PairingState.WAITING);
    Test.assert(flow.tokenRequestBody() != null);
    return true;
}

(:test)
function pairingFlowLinksWhenApproved(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.onTokenResponse(new ApiResult(200, {"token" => "device-token", "username" => "ana"}));
    Test.assertEqual(flow.state, PairingState.LINKED);
    Test.assert("device-token".equals(flow.token));
    Test.assert("ana".equals(flow.username));
    Test.assert(!flow.isActive());
    Test.assert(!flow.canRetry());
    Test.assert(flow.tokenRequestBody() == null);
    return true;
}

(:test)
function pairingFlowExpires(logger as Test.Logger) as Boolean {
    var expired = PairingFlowFixtures.waiting();
    expired.onTokenResponse(new ApiResult(410, {"error" => "expired_token"}));
    Test.assertEqual(expired.state, PairingState.EXPIRED);
    Test.assert(expired.canRetry());
    Test.assert(expired.tokenRequestBody() == null);

    var unknown = PairingFlowFixtures.waiting();
    unknown.onTokenResponse(new ApiResult(404, {"error" => "unknown_device_code"}));
    Test.assertEqual(unknown.state, PairingState.EXPIRED);
    return true;
}

(:test)
function pairingFlowCanBeCancelled(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.cancel();
    Test.assertEqual(flow.state, PairingState.CANCELLED);
    Test.assert(flow.tokenRequestBody() == null);
    // A response that arrives after backing out is ignored.
    flow.onTokenResponse(new ApiResult(200, {"token" => "late", "username" => "ana"}));
    Test.assertEqual(flow.state, PairingState.CANCELLED);
    Test.assert(flow.token == null);

    var requesting = new PairingFlow();
    requesting.start("https://padel.example.com");
    requesting.cancel();
    Test.assertEqual(requesting.state, PairingState.CANCELLED);
    requesting.onCodeResponse(new ApiResult(200, {"device_code" => "d", "user_code" => "ABC234"}), 1000);
    Test.assertEqual(requesting.state, PairingState.CANCELLED);
    return true;
}

(:test)
function pairingFlowCancelDoesNotUndoALink(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.onTokenResponse(new ApiResult(200, {"token" => "device-token", "username" => "ana"}));
    flow.cancel();
    Test.assertEqual(flow.state, PairingState.LINKED);
    return true;
}

(:test)
function pairingFlowGivesUpAfterRepeatedNoConnection(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.onTokenResponse(new ApiResult(-104, null));
    flow.onTokenResponse(new ApiResult(-2, null));
    Test.assertEqual(flow.state, PairingState.WAITING);
    // A successful poll in between resets the count.
    flow.onTokenResponse(new ApiResult(428, null));
    flow.onTokenResponse(new ApiResult(-104, null));
    flow.onTokenResponse(new ApiResult(-104, null));
    Test.assertEqual(flow.state, PairingState.WAITING);
    flow.onTokenResponse(new ApiResult(-104, null));
    Test.assertEqual(flow.state, PairingState.NO_CONNECTION);
    Test.assert(flow.canRetry());
    return true;
}

(:test)
function pairingFlowReportsAnErrorForABadTokenResponse(logger as Test.Logger) as Boolean {
    var badRequest = PairingFlowFixtures.waiting();
    badRequest.onTokenResponse(new ApiResult(400, {"error" => "device_code is required"}));
    Test.assertEqual(badRequest.state, PairingState.ERROR);

    var missingToken = PairingFlowFixtures.waiting();
    missingToken.onTokenResponse(new ApiResult(200, {"username" => "ana"}));
    Test.assertEqual(missingToken.state, PairingState.ERROR);
    return true;
}

(:test)
function pairingFlowStartsAgainFromScratch(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.onTokenResponse(new ApiResult(410, null));
    Test.assert(flow.start("https://padel.example.com"));
    Test.assertEqual(flow.state, PairingState.REQUESTING_CODE);
    Test.assert(flow.userCode == null);
    Test.assertEqual(flow.intervalSeconds, 5);
    return true;
}

(:test)
function pairingFlowRetriesServerErrorsWhilePolling(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.onTokenResponse(new ApiResult(500, {"error" => "Internal server error"}));
    flow.onTokenResponse(new ApiResult(503, null));
    Test.assertEqual(flow.state, PairingState.WAITING);
    Test.assert(flow.tokenRequestBody() != null);
    flow.onTokenResponse(new ApiResult(502, null));
    Test.assertEqual(flow.state, PairingState.ERROR);
    Test.assert(flow.canRetry());
    return true;
}

(:test)
function pairingFlowReportsRateLimitingForTheCode(logger as Test.Logger) as Boolean {
    var flow = new PairingFlow();
    flow.start("https://padel.example.com");
    flow.onCodeResponse(new ApiResult(429, {"error" => "Too many requests"}), 1000);
    Test.assertEqual(flow.state, PairingState.RATE_LIMITED);
    Test.assert(!flow.isActive());
    Test.assert(flow.tokenRequestBody() == null);
    // The user can try again later.
    Test.assert(flow.canRetry());
    Test.assert(flow.start("https://padel.example.com"));
    Test.assertEqual(flow.state, PairingState.REQUESTING_CODE);
    return true;
}

(:test)
function pairingFlowExpiresLocallyAfterExpiresIn(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    var received = PairingFlowFixtures.codeTime();
    var expiresAt = flow.expiresAt;
    Test.assert(expiresAt != null);
    Test.assertEqual(expiresAt as Number, received + 600);
    Test.assert(!flow.expireIfDue(received + 599));
    Test.assertEqual(flow.state, PairingState.WAITING);
    Test.assert(flow.tokenRequestBody() != null);

    Test.assert(flow.expireIfDue(received + 600));
    Test.assertEqual(flow.state, PairingState.EXPIRED);
    Test.assert(flow.tokenRequestBody() == null);
    Test.assert(flow.canRetry());
    // Only expires once, and a late approval is ignored.
    Test.assert(!flow.expireIfDue(received + 700));
    flow.onTokenResponse(new ApiResult(200, {"token" => "late", "username" => "ana"}));
    Test.assertEqual(flow.state, PairingState.EXPIRED);
    Test.assert(flow.token == null);
    return true;
}

(:test)
function pairingFlowDoesNotExpireLocallyWithoutExpiresIn(logger as Test.Logger) as Boolean {
    var flow = new PairingFlow();
    flow.start("https://padel.example.com");
    flow.onCodeResponse(new ApiResult(200, {"device_code" => "d", "user_code" => "ABC234", "expires_in" => 0}), 1000);
    Test.assert(flow.expiresAt == null);
    Test.assert(!flow.expireIfDue(1000000));
    Test.assertEqual(flow.state, PairingState.WAITING);
    // Starting again forgets the deadline of the previous code.
    var old = PairingFlowFixtures.waiting();
    old.start("https://padel.example.com");
    Test.assert(old.expiresAt == null);
    return true;
}

(:test)
function pairingFlowDoesNotExpireOnceLinked(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.onTokenResponse(new ApiResult(200, {"token" => "device-token", "username" => "ana"}));
    Test.assert(!flow.expireIfDue(PairingFlowFixtures.codeTime() + 600));
    Test.assertEqual(flow.state, PairingState.LINKED);
    return true;
}

(:test)
function pairingFlowSlowsDownWhenAsked(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    Test.assertEqual(flow.pollDelayMs(), 7000);
    flow.onTokenResponse(new ApiResult(400, {"error" => "slow_down"}));
    Test.assertEqual(flow.state, PairingState.WAITING);
    Test.assert(flow.tokenRequestBody() != null);
    Test.assertEqual(flow.intervalSeconds, 12);
    Test.assertEqual(flow.pollDelayMs(), 12000);
    // The longer interval stays for later polls, and each slow_down adds 5 s.
    flow.onTokenResponse(new ApiResult(428, {"error" => "authorization_pending"}));
    Test.assertEqual(flow.pollDelayMs(), 12000);
    flow.onTokenResponse(new ApiResult(400, {"error" => "slow_down"}));
    Test.assertEqual(flow.state, PairingState.WAITING);
    Test.assertEqual(flow.pollDelayMs(), 17000);
    // Starting again goes back to the default interval.
    flow.start("https://padel.example.com");
    Test.assertEqual(flow.pollDelayMs(), 5000);
    return true;
}

(:test)
function pairingFlowEndsOnAnotherBadRequest(logger as Test.Logger) as Boolean {
    var flow = PairingFlowFixtures.waiting();
    flow.onTokenResponse(new ApiResult(400, {"error" => "invalid_grant"}));
    Test.assertEqual(flow.state, PairingState.ERROR);
    Test.assert(flow.tokenRequestBody() == null);

    var noBody = PairingFlowFixtures.waiting();
    noBody.onTokenResponse(new ApiResult(400, null));
    Test.assertEqual(noBody.state, PairingState.ERROR);
    return true;
}
