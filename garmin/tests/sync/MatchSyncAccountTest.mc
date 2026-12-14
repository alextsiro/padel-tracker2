import Toybox.Lang;
import Toybox.Test;

// Run No Evil tests for how MatchSync uses the linked account (#156): "me"
// by user id, the id fetched when missing, and queued matches bound to the
// account that saved them. Storage is put back at the end of each test.

(:test)
function matchSyncDoesNotSendAMatchOfAnotherAccount(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    // k1 was saved while "bob" (id 5) was linked; k2 belongs to "ana".
    var theirs = SyncFixtures.entry("k1");
    theirs.bindTo(5, "bob");
    MatchQueue.put(theirs);
    var mine = SyncFixtures.entry("k2");
    mine.bindTo(1, "ana");
    MatchQueue.put(mine);
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    var client = new FakeMatchClient();
    client.respondWith(201, {"message" => "Match recorded", "matchId" => 9});
    var sync = new MatchSync(client, null);
    sync.start();
    // Only ana's match is sent; bob's stays queued, not refused, for discard.
    Test.assertEqual(client.paths.size(), 1);
    Test.assert("k2".equals(client.keys[0] as String));
    Test.assertEqual(MatchQueue.count(), 1);
    var kept = MatchQueue.find("k1") as QueuedMatch;
    Test.assert(!kept.isRefused());
    Test.assert(kept.isOtherAccount(1, "ana"));
    Test.assertEqual(sync.otherAccount, 1);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_OTHER_ACCOUNT);
    // The next run does not send it either.
    sync.start();
    Test.assertEqual(client.paths.size(), 1);
    // Once discarded, nothing is left.
    MatchQueue.remove("k1");
    sync.start();
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_NOTHING);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncDoesNotSendAMatchBoundByNameToAnotherAccount(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    // Saved while "bob" was linked but his id was not known yet.
    var theirs = SyncFixtures.entry("k1");
    theirs.bindTo(null, "bob");
    MatchQueue.put(theirs);
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    var client = new FakeMatchClient();
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(client.paths.size(), 0);
    Test.assertEqual(MatchQueue.count(), 1);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_OTHER_ACCOUNT);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncBindsAMatchWithoutAccountToTheLinkedOne(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    // Queued before matches recorded their account, or while unlinked.
    MatchQueue.put(SyncFixtures.entry("k1"));
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    var client = new FakeMatchClient();
    // The answer is lost: the server may have recorded it as ana.
    client.respondWith(-104, null);
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(client.paths.size(), 1);
    var bound = MatchQueue.find("k1") as QueuedMatch;
    var boundId = bound.accountId;
    Test.assert(boundId != null);
    Test.assertEqual(boundId as Number, 1);
    Test.assert("ana".equals(bound.accountName as String));
    // After a relink to bob it is no longer sent, as bob or as anyone.
    TokenStore.save("other-token", "bob");
    TokenStore.saveUserId(5);
    sync.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_OTHER_ACCOUNT);
    // Back on ana it is sent with its first key.
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    client.respondWith(200, {"message" => "Match already recorded", "matchId" => 9});
    sync.start();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert("k1".equals(client.keys[1] as String));
    Test.assertEqual(MatchQueue.count(), 0);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncFetchesAMissingUserIdBeforeSending(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    // Linked before the watch stored user ids: only the token and name.
    TokenStore.save("test-token", "ana");
    var entry = SyncFixtures.entry("k1");
    entry.bindTo(null, "ana");
    MatchQueue.put(entry);
    var client = new FakeMatchClient();
    client.respondWith(200, {"user" => {"userId" => 4, "username" => "ana"}});
    client.respondWith(201, {"message" => "Match recorded", "matchId" => 9});
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(AccountPaths.ME.equals(client.paths[0]));
    Test.assert(SyncKeys.MATCHES_PATH.equals(client.paths[1]));
    var mine = client.bodies[0].get("team1_player1") as Dictionary;
    Test.assertEqual(mine.get("userId") as Number, 4);
    var stored = TokenStore.userId();
    Test.assert(stored != null);
    Test.assertEqual(stored as Number, 4);
    Test.assertEqual(MatchQueue.count(), 0);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_SAVED);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncWaitsWhenTheUserIdCannotBeFetched(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("test-token", "ana");
    MatchQueue.put(SyncFixtures.entry("k1"));
    MatchQueue.put(SyncFixtures.entry("k2"));
    var client = new FakeMatchClient();
    // Offline: GET /api/me is asked once, nothing is posted.
    client.respondWith(-104, null);
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(AccountPaths.ME.equals(client.paths[0]));
    Test.assertEqual(sync.state, SyncState.DONE);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_WAITING);
    Test.assertEqual(MatchQueue.count(), 2);
    // A body without a user (a token the server no longer reads) waits too.
    client.respondWith(200, {"user" => null});
    sync.start();
    Test.assertEqual(client.paths.size(), 2);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_WAITING);
    // A 401 unlinks, as for a match.
    client.respondWith(401, {"error" => "Invalid token"});
    sync.start();
    Test.assertEqual(client.paths.size(), 3);
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_UNLINKED);
    Test.assertEqual(MatchQueue.count(), 2);
    data.restore();
    session.restore();
    return true;
}

(:test)
function queuedMatchKeepsItsAccount(logger as Test.Logger) as Boolean {
    var entry = SyncFixtures.entry("k1");
    Test.assert(entry.accountId == null);
    // Not bound: no account is "another" one.
    Test.assert(!entry.isOtherAccount(1, "ana"));
    Test.assert(entry.bindTo(1, "ana"));
    // Binding fills only what is missing.
    Test.assert(!entry.bindTo(5, "bob"));
    Test.assertEqual(entry.accountId as Number, 1);
    var copy = QueuedMatch.fromData(entry.toData()) as QueuedMatch;
    Test.assertEqual(copy.accountId as Number, 1);
    Test.assert("ana".equals(copy.accountName as String));
    Test.assert(!copy.isOtherAccount(1, "ana"));
    Test.assert(copy.isOtherAccount(5, "bob"));
    // Ids win over names; without the linked id, names are compared.
    Test.assert(!copy.isOtherAccount(1, "renamed"));
    Test.assert(copy.isOtherAccount(null, "bob"));
    Test.assert(!copy.isOtherAccount(null, "ana"));
    // While unlinked nothing is "another" account.
    Test.assert(!copy.isOtherAccount(null, null));
    // Change players is offered only for a refused match of this account.
    copy.refuse("Bad players");
    Test.assert(copy.canChangePlayers(1, "ana"));
    Test.assert(!copy.canChangePlayers(5, "bob"));
    // An entry stored before #156 has no account, and a bad one is ignored.
    var legacy = QueuedMatch.fromData({"key" => "k2", "us" => 2, "them" => 0,
        "accountId" => "x", "accountName" => ""}) as QueuedMatch;
    Test.assert(legacy.accountId == null);
    Test.assert(legacy.accountName == null);
    return true;
}

(:test)
function matchControllerQueuesTheMatchForTheLinkedAccount(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    TokenStore.save("test-token", "ana");
    TokenStore.saveUserId(1);
    var controller = new MatchController(new PadelMatch(1, true, MatchTeam.US), false, "k1");
    var entry = controller.toQueued();
    Test.assertEqual(entry.accountId as Number, 1);
    Test.assert("ana".equals(entry.accountName as String));
    // Saved while unlinked: no account yet, the first one to send it takes it.
    TokenStore.clear();
    var unbound = controller.toQueued();
    Test.assert(unbound.accountId == null);
    Test.assert(unbound.accountName == null);
    session.restore();
    return true;
}
