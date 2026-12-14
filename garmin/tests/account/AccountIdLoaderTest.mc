import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for AccountIdLoader and the user id in TokenStore
// (#156). Each test puts the stored session back at the end.

(:test)
function accountIdLoaderStoresTheUserIdFromMe(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(200, {"user" => {"userId" => 7, "username" => "ana", "email" => "ana@example.com"}});
    var counter = new ResultCounter();
    Test.assert(new AccountIdLoader(client, counter.method(:onResult)).start());
    Test.assert(AccountPaths.ME.equals(client.paths[0]));
    var stored = TokenStore.userId();
    Test.assert(stored != null);
    Test.assertEqual(stored as Number, 7);
    Test.assertEqual(counter.calls, 1);
    session.restore();
    return true;
}

(:test)
function accountIdLoaderSendsNothingWhenUnlinkedOrWithoutServer(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.clear();
    var client = new FakeApiClient();
    Test.assert(!new AccountIdLoader(client, null).start());
    Test.assertEqual(client.paths.size(), 0);
    TokenStore.save("test-token", "ana");
    Test.assert(!new AccountIdLoader(null, null).start());
    Test.assert(TokenStore.userId() == null);
    session.restore();
    return true;
}

(:test)
function accountIdLoaderIgnoresAnAnswerForAnotherLink(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("old-token", "ana");
    var client = new DeferredApiClient(null);
    var loader = new AccountIdLoader(client, null);
    Test.assert(loader.start());
    // The watch is linked to another account before the answer arrives.
    TokenStore.save("new-token", "bob");
    client.onResponse(200, {"user" => {"userId" => 7, "username" => "ana"}});
    Test.assert(TokenStore.userId() == null);
    session.restore();
    return true;
}

(:test)
function accountIdLoaderReadsOnlyAWholeUserId(logger as Test.Logger) as Boolean {
    Test.assert(AccountIdLoader.userIdFrom(new ApiResult(200, {"user" => null})) == null);
    Test.assert(AccountIdLoader.userIdFrom(new ApiResult(200, {"user" => {"userId" => "7"}})) == null);
    Test.assert(AccountIdLoader.userIdFrom(new ApiResult(200, {"user" => {"username" => "ana"}})) == null);
    Test.assert(AccountIdLoader.userIdFrom(new ApiResult(200, null)) == null);
    Test.assert(AccountIdLoader.userIdFrom(new ApiResult(500, {"user" => {"userId" => 7}})) == null);
    Test.assert(AccountIdLoader.userIdFrom(new ApiResult(-104, null)) == null);
    var id = AccountIdLoader.userIdFrom(new ApiResult(200, {"user" => {"userId" => 12}}));
    Test.assert(id != null);
    Test.assertEqual(id as Number, 12);
    return true;
}

(:test)
function accountIdLoaderKeepsNoIdWhenMeFails(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    var client = new FakeApiClient();
    client.respondWith(-104, null);
    var counter = new ResultCounter();
    Test.assert(new AccountIdLoader(client, counter.method(:onResult)).start());
    Test.assert(TokenStore.userId() == null);
    // The caller still hears about the failure.
    Test.assertEqual(counter.calls, 1);
    session.restore();
    return true;
}

(:test)
function tokenStoreKeepsTheUserIdUntilTheNextLink(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    Test.assert(TokenStore.userId() == null);
    TokenStore.saveUserId(7);
    var stored = TokenStore.userId();
    Test.assert(stored != null);
    Test.assertEqual(stored as Number, 7);
    // A new link never inherits the id of the account linked before.
    TokenStore.save("other-token", "bob");
    Test.assert(TokenStore.userId() == null);
    TokenStore.saveUserId(8);
    TokenStore.clear();
    Test.assert(TokenStore.userId() == null);
    session.restore();
    return true;
}

(:test)
function pairingControllerStoresTheUserIdAfterLinking(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.clear();
    var client = new FakeApiClient();
    client.respondWith(200, {"device_code" => "secret", "user_code" => "ABC234", "interval" => 5});
    client.respondWith(200, {"token" => "device-token", "username" => "ana"});
    client.respondWith(200, {"user" => {"userId" => 7, "username" => "ana"}});
    var controller = new PairingController(client, null);
    controller.start();
    controller.poll();
    Test.assertEqual(controller.flow.state, PairingState.LINKED);
    // Right after the token, the watch asks who it is linked as.
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(AccountPaths.ME.equals(client.paths[2]));
    var stored = TokenStore.userId();
    Test.assert(stored != null);
    Test.assertEqual(stored as Number, 7);
    controller.cancel();
    session.restore();
    return true;
}
