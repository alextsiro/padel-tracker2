import Toybox.Lang;
import Toybox.Test;
import Toybox.Time;

(:test)
function pairingControllerShowsNoServerWithoutAClient(logger as Test.Logger) as Boolean {
    var counter = new CallCounter();
    var controller = new PairingController(null, counter.method(:onCall));
    controller.start();
    Test.assertEqual(controller.flow.state, PairingState.NO_SERVER);
    Test.assertEqual(counter.calls, 1);
    return true;
}

(:test)
function pairingControllerPollsUntilLinkedAndStoresTheToken(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    TokenStore.clear();
    var client = new FakeApiClient();
    client.respondWith(200, {"device_code" => "secret", "user_code" => "ABC234", "interval" => 5});
    var controller = new PairingController(client, null);

    controller.start();
    Test.assertEqual(controller.flow.state, PairingState.WAITING);
    Test.assert(PairingPaths.CODE.equals(client.paths[0]));

    client.respondWith(428, {"error" => "authorization_pending"});
    controller.poll();
    Test.assertEqual(controller.flow.state, PairingState.WAITING);
    Test.assert(PairingPaths.TOKEN.equals(client.paths[1]));
    Test.assert("secret".equals((client.lastBody as Dictionary).get("device_code") as String));
    Test.assert(!TokenStore.isPaired());

    client.respondWith(200, {"token" => "device-token", "username" => "ana"});
    controller.poll();
    Test.assertEqual(controller.flow.state, PairingState.LINKED);
    Test.assert("device-token".equals(TokenStore.token()));
    Test.assert("ana".equals(TokenStore.username()));
    // The flow does not keep a copy of the token once it is stored.
    Test.assert(controller.flow.token == null);

    controller.cancel();
    saved.restore();
    return true;
}

(:test)
function pairingControllerStopsPollingWhenCancelled(logger as Test.Logger) as Boolean {
    var client = new FakeApiClient();
    client.respondWith(200, {"device_code" => "secret", "user_code" => "ABC234", "interval" => 5});
    var controller = new PairingController(client, null);
    controller.start();
    controller.cancel();
    Test.assertEqual(controller.flow.state, PairingState.CANCELLED);
    controller.poll();
    Test.assertEqual(client.paths.size(), 1);
    return true;
}

(:test)
function pairingControllerReportsExpiry(logger as Test.Logger) as Boolean {
    var client = new FakeApiClient();
    client.respondWith(200, {"device_code" => "secret", "user_code" => "ABC234", "interval" => 5});
    client.respondWith(410, {"error" => "expired_token"});
    var controller = new PairingController(client, null);
    controller.start();
    controller.poll();
    Test.assertEqual(controller.flow.state, PairingState.EXPIRED);
    controller.cancel();
    return true;
}

(:test)
function pairingControllerIgnoresALateResponseAfterCancel(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    TokenStore.clear();
    var counter = new CallCounter();
    var client = new FakeApiClient();
    client.respondWith(200, {"device_code" => "secret", "user_code" => "ABC234", "interval" => 5});
    var controller = new PairingController(client, counter.method(:onCall));
    controller.start();
    var calls = counter.calls;
    controller.cancel();
    // An approval that was already on its way when the user backed out.
    controller.onTokenResponse(new ApiResult(200, {"token" => "late-token", "username" => "ana"}));
    controller.onCodeResponse(new ApiResult(200, {"device_code" => "d", "user_code" => "XYZ234"}));
    Test.assertEqual(counter.calls, calls);
    Test.assertEqual(controller.flow.state, PairingState.CANCELLED);
    Test.assert(!TokenStore.isPaired());
    saved.restore();
    return true;
}

(:test)
function pairingControllerStopsPollingOnceTheCodeExpires(logger as Test.Logger) as Boolean {
    var counter = new CallCounter();
    var client = new FakeApiClient();
    client.respondWith(200, {"device_code" => "secret", "user_code" => "ABC234", "interval" => 5, "expires_in" => 600});
    var controller = new PairingController(client, counter.method(:onCall));
    controller.start();
    var deadline = controller.flow.expiresAt;
    Test.assert(deadline != null);
    Test.assert((deadline as Number) >= Time.now().value() + 599);

    // The deadline passed while the watch waited for the next poll.
    controller.flow.expiresAt = Time.now().value() - 1;
    var calls = counter.calls;
    controller.poll();
    Test.assertEqual(controller.flow.state, PairingState.EXPIRED);
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(counter.calls, calls + 1);
    controller.cancel();
    return true;
}

(:test)
function pairingControllerReportsRateLimiting(logger as Test.Logger) as Boolean {
    var client = new FakeApiClient();
    client.respondWith(429, {"error" => "Too many requests"});
    var controller = new PairingController(client, null);
    controller.start();
    Test.assertEqual(controller.flow.state, PairingState.RATE_LIMITED);
    controller.poll();
    Test.assertEqual(client.paths.size(), 1);
    controller.cancel();
    return true;
}

(:test)
function pairingControllerKeepsPollingAfterSlowDown(logger as Test.Logger) as Boolean {
    var client = new FakeApiClient();
    client.respondWith(200, {"device_code" => "secret", "user_code" => "ABC234", "interval" => 5});
    client.respondWith(400, {"error" => "slow_down"});
    var controller = new PairingController(client, null);
    controller.start();
    controller.poll();
    Test.assertEqual(controller.flow.state, PairingState.WAITING);
    Test.assertEqual(controller.flow.pollDelayMs(), 10000);
    controller.cancel();
    return true;
}
