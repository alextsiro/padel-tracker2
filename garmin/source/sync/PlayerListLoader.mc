import Toybox.Lang;

// Fetches GET /api/watch/players and keeps the list in PlayerCache, so the
// player picker shows the latest list and still works offline. Holds no
// WatchUi code.
class PlayerListLoader {

    private var _client as ApiClient or Null;

    // `client` is null when no server is configured.
    function initialize(client as ApiClient or Null) {
        _client = client;
    }

    // Asks for the list when the watch is linked. Returns true when a
    // request was sent.
    function start() as Boolean {
        var client = _client;
        if (client == null || !TokenStore.isPaired()) {
            return false;
        }
        client.get(SyncKeys.PLAYERS_PATH, method(:onPlayersResponse));
        return true;
    }

    // The Players screen closes: cancel the request, so a late answer (or
    // 401) does not reach a screen that is gone.
    function cancel() as Void {
        var client = _client;
        _client = null;
        if (client != null) {
            client.cancel();
        }
    }

    function onPlayersResponse(result as ApiResult) as Void {
        // The request holds this loader; drop the client so nothing is kept.
        _client = null;
        if (result.status != ApiStatus.SUCCESS) {
            return;
        }
        var players = WatchPlayer.listFromData(result.data);
        var username = TokenStore.username();
        if (players != null && username != null) {
            PlayerCache.save(players, username);
        }
    }
}
