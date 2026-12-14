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
    // A body without a whole user id waits too.
    client.respondWith(200, {"user" => {"username" => "ana"}});
    sync.start();
    Test.assertEqual(client.paths.size(), 2);
    Test.assert(TokenStore.isPaired());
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

(:test)
function matchSyncUnlinksWhenTheServerKnowsNoUser(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    var summary = new StoredSummaryCache();
    data.clear();
    // Linked before #156 (no user id) with a token the server no longer
    // reads: GET /api/me answers 200 {"user": null} (#167).
    TokenStore.save("test-token", "ana");
    MatchQueue.put(SyncFixtures.entry("k1"));
    var linkWatch = new CallCounter();
    var changes = new CallCounter();
    var client = new DeferredApiClient(linkWatch.method(:onCall));
    var sync = new MatchSync(client, changes.method(:onCall));
    sync.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assert(AccountPaths.ME.equals(client.paths[0]));
    var calls = changes.calls;
    client.onResponse(200, {"user" => null});
    // Treated like a 401: the account is forgotten and Link watch opens.
    Test.assert(!TokenStore.isPaired());
    Test.assertEqual(linkWatch.calls, 1);
    Test.assertEqual(client.paths.size(), 1);
    Test.assertEqual(sync.state, SyncState.DONE);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_UNLINKED);
    // The view was replaced by Link watch and is not called back.
    Test.assertEqual(changes.calls, calls);
    // The match is kept, to be sent after linking again.
    Test.assertEqual(MatchQueue.count(), 1);
    summary.restore();
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncKeepsANewerLinkWhenAnOldTokenHasNoUser(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("old-token", "ana");
    MatchQueue.put(SyncFixtures.entry("k1"));
    var linkWatch = new CallCounter();
    var client = new DeferredApiClient(linkWatch.method(:onCall));
    var sync = new MatchSync(client, null);
    sync.start();
    // The watch is linked to bob before the answer for ana's token arrives.
    TokenStore.save("new-token", "bob");
    client.onResponse(200, {"user" => null});
    Test.assert("new-token".equals(TokenStore.token() as String));
    Test.assertEqual(linkWatch.calls, 0);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_WAITING);
    Test.assertEqual(MatchQueue.count(), 1);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncWaitsOnA401ForAnOldToken(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.save("old-token", "ana");
    TokenStore.saveUserId(1);
    MatchQueue.put(SyncFixtures.entry("k1"));
    var linkWatch = new CallCounter();
    var client = new DeferredApiClient(linkWatch.method(:onCall));
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(client.paths.size(), 1);
    // Relinked as bob while ana's POST was in flight; its 401 arrives late.
    TokenStore.save("new-token", "bob");
    TokenStore.saveUserId(5);
    client.onResponse(401, {"error" => "Unauthorized"});
    Test.assert(TokenStore.isPaired());
    Test.assertEqual(linkWatch.calls, 0);
    Test.assertEqual(sync.state, SyncState.DONE);
    Test.assertEqual(sync.outcome(), SyncState.OUTCOME_WAITING);
    Test.assertEqual(MatchQueue.count(), 1);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchSyncReadsANoUserAnswer(logger as Test.Logger) as Boolean {
    Test.assert(MatchSync.isNoUser(new ApiResult(200, {"user" => null})));
    Test.assert(!MatchSync.isNoUser(new ApiResult(200, {"user" => {"userId" => 1}})));
    Test.assert(!MatchSync.isNoUser(new ApiResult(200, {})));
    Test.assert(!MatchSync.isNoUser(new ApiResult(200, null)));
    Test.assert(!MatchSync.isNoUser(new ApiResult(500, {"user" => null})));
    return true;
}

(:test)
function matchQueueBindsLegacyMatchesToTheLinkedUsernameOnce(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    // Queued by a version from before #156 while ana was linked (no id
    // stored yet), next to a match that already belongs to bob.
    MatchQueue.put(SyncFixtures.entry("k1"));
    var theirs = SyncFixtures.entry("k2");
    theirs.bindTo(5, "bob");
    MatchQueue.put(theirs);
    TokenStore.save("test-token", "ana");
    // First start after the update.
    Test.assertEqual(MatchQueue.bindLegacyMatches(), 1);
    var legacy = MatchQueue.find("k1") as QueuedMatch;
    Test.assert("ana".equals(legacy.accountName as String));
    Test.assert(legacy.accountId == null);
    var other = MatchQueue.find("k2") as QueuedMatch;
    Test.assertEqual(other.accountId as Number, 5);
    Test.assert("bob".equals(other.accountName as String));
    // Later starts do nothing: a match saved while unlinked keeps going to
    // the first account that sends it.
    MatchQueue.put(SyncFixtures.entry("k3"));
    Test.assertEqual(MatchQueue.bindLegacyMatches(), 0);
    Test.assert((MatchQueue.find("k3") as QueuedMatch).accountName == null);
    // After a relink to carl, ana's old match is not sent as carl.
    TokenStore.save("other-token", "carl");
    TokenStore.saveUserId(7);
    var client = new FakeMatchClient();
    client.respondWith(201, {"message" => "Match recorded", "matchId" => 9});
    var sync = new MatchSync(client, null);
    sync.start();
    Test.assertEqual(client.paths.size(), 1);
    Test.assert("k3".equals(client.keys[0] as String));
    Test.assertEqual(sync.otherAccount, 2);
    Test.assert(MatchQueue.find("k1") != null);
    data.restore();
    session.restore();
    return true;
}

(:test)
function matchQueueLeavesLegacyMatchesUnboundWhileUnlinked(logger as Test.Logger) as Boolean {
    var session = new StoredSession();
    var data = new StoredSyncData();
    data.clear();
    TokenStore.clear();
    MatchQueue.put(SyncFixtures.entry("k1"));
    Test.assertEqual(MatchQueue.bindLegacyMatches(), 0);
    var entry = MatchQueue.find("k1") as QueuedMatch;
    Test.assert(entry.accountId == null);
    Test.assert(entry.accountName == null);
    // It ran: linking later does not bind them at the next start either.
    TokenStore.save("test-token", "ana");
    Test.assertEqual(MatchQueue.bindLegacyMatches(), 0);
    // bindUnbound() fills the id too when it is known.
    Test.assertEqual(MatchQueue.bindUnbound(4, "ana"), 1);
    var bound = MatchQueue.find("k1") as QueuedMatch;
    Test.assertEqual(bound.accountId as Number, 4);
    Test.assertEqual(MatchQueue.bindUnbound(4, "ana"), 0);
    data.restore();
    session.restore();
    return true;
}
