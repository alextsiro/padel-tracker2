import Toybox.Lang;
import Toybox.Time;

// Drives a SummaryFlow: reads the cache, sends the summary request through
// an ApiClient and stores a fresh summary in SummaryCache. Holds no WatchUi
// code; the view only draws `flow` and is told to redraw through `onChange`.
class StatsController {

    var flow as SummaryFlow;

    private var _client as ApiClient or Null;
    private var _onChange as Method or Null;

    // `client` is null when no server is configured. `onChange` is called
    // with no arguments after every state change.
    function initialize(client as ApiClient or Null, onChange as Method or Null) {
        flow = new SummaryFlow();
        _client = client;
        _onChange = onChange;
    }

    // Loads the summary, showing the cached one meanwhile.
    function start() as Void {
        var client = _client;
        var server = client == null ? null : client.baseUrl();
        var cached = SummaryCache.load(TokenStore.username());
        if (flow.start(server, TokenStore.isPaired(), cached) && client != null) {
            client.get(StatsKeys.SUMMARY_PATH, method(:onSummaryResponse));
        }
        notify();
    }

    function onSummaryResponse(result as ApiResult) as Void {
        var fresh = flow.onResponse(result, Time.now().value());
        var username = TokenStore.username();
        if (fresh != null && username != null) {
            SummaryCache.save(fresh, username);
        }
        if (flow.state == StatsState.UNPAIRED || result.status == ApiStatus.UNAUTHORIZED) {
            // The ApiClient has cleared the token and replaced this screen
            // with Link watch: forget the stats and the view.
            SummaryCache.clear();
            _onChange = null;
            return;
        }
        notify();
    }

    // The screen closes: drop the `onChange` callback, which points back at
    // the view (Monkey C counts references and cannot free cycles), and
    // cancel the request, so a late 401 does not open Link watch over
    // whatever screen is showing then.
    function cancel() as Void {
        _onChange = null;
        var client = _client;
        if (client != null) {
            client.cancel();
        }
        flow.cancel();
    }

    private function notify() as Void {
        var onChange = _onChange;
        if (onChange != null) {
            onChange.invoke();
        }
    }
}
