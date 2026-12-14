import Toybox.Lang;
import Toybox.Timer;

// Drives a PairingFlow: sends its requests through an ApiClient, polls on a
// timer every `interval` seconds and stores the token once it arrives. Holds
// no WatchUi code; the Link watch view only draws `flow` and is told to
// redraw through `onChange`.
class PairingController {

    var flow as PairingFlow;

    private var _client as ApiClient or Null;
    private var _onChange as Method or Null;
    private var _timer as Timer.Timer or Null;

    // `client` is null when no server is configured. `onChange` is called
    // with no arguments after every state change.
    function initialize(client as ApiClient or Null, onChange as Method or Null) {
        flow = new PairingFlow();
        _client = client;
        _onChange = onChange;
        _timer = null;
    }

    // Starts pairing, or starts again after it ended.
    function start() as Void {
        stopTimer();
        var client = _client;
        if (client == null) {
            flow.start(null);
        } else if (flow.start(client.baseUrl())) {
            client.post(PairingFlow.CODE_PATH, {}, method(:onCodeResponse));
        }
        notify();
    }

    function onCodeResponse(result as ApiResult) as Void {
        flow.onCodeResponse(result);
        schedulePoll();
        notify();
    }

    // Timer callback: asks the server whether the code was approved.
    function poll() as Void {
        var body = flow.tokenRequestBody();
        var client = _client;
        if (body != null && client != null) {
            client.post(PairingFlow.TOKEN_PATH, body, method(:onTokenResponse));
        }
    }

    function onTokenResponse(result as ApiResult) as Void {
        flow.onTokenResponse(result);
        var token = flow.token;
        var username = flow.username;
        if (flow.state == PairingState.LINKED && token != null && username != null) {
            TokenStore.save(token, username);
            // Keep the secret in one place only.
            flow.token = null;
        }
        schedulePoll();
        notify();
    }

    // The user backed out: stop polling. A response still on its way is
    // ignored by the flow.
    function cancel() as Void {
        stopTimer();
        flow.cancel();
    }

    private function schedulePoll() as Void {
        if (flow.state != PairingState.WAITING) {
            return;
        }
        var timer = _timer;
        if (timer == null) {
            timer = new Timer.Timer();
            _timer = timer;
        }
        timer.start(method(:poll), flow.pollDelayMs(), false);
    }

    private function stopTimer() as Void {
        var timer = _timer;
        if (timer != null) {
            timer.stop();
        }
    }

    private function notify() as Void {
        var onChange = _onChange;
        if (onChange != null) {
            onChange.invoke();
        }
    }
}
