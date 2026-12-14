import Toybox.Lang;

// The pairing state machine (device code flow, #93): request a code, show
// it, poll for the token every `interval` seconds until it is approved,
// expires (as the server says, or locally once `expires_in` has passed) or
// the user backs out. Holds no WatchUi, timer or network code so
// every state can be unit-tested; PairingController does the I/O.
class PairingFlow {

    // Used when the server sends no usable `interval` or `verification_path`.
    const DEFAULT_INTERVAL_SECONDS = 5;
    const DEFAULT_VERIFICATION_PATH = "/link";

    // Consecutive failed polls (no connection or a 5xx) before giving up.
    const MAX_POLL_FAILURES = 3;

    // Seconds added to the poll interval on each `slow_down` (RFC 8628 3.5).
    const SLOW_DOWN_SECONDS = 5;

    var state as Number;
    var userCode as String or Null;
    var verificationPath as String;
    var intervalSeconds as Number;
    var username as String or Null;
    // Only set in the LINKED state, until the controller has stored it.
    var token as String or Null;
    // When the code expires (Time.now().value(), in seconds), from
    // `expires_in`; null when the server sent none.
    var expiresAt as Number or Null;

    private var _deviceCode as String or Null;
    private var _pollFailures as Number;

    function initialize() {
        state = PairingState.IDLE;
        userCode = null;
        verificationPath = DEFAULT_VERIFICATION_PATH;
        intervalSeconds = DEFAULT_INTERVAL_SECONDS;
        username = null;
        token = null;
        expiresAt = null;
        _deviceCode = null;
        _pollFailures = 0;
    }

    // Starts (or restarts) pairing. Returns true when the caller should now
    // POST to PairingPaths.CODE; false when no server is configured.
    function start(serverUrl as String or Null) as Boolean {
        userCode = null;
        verificationPath = DEFAULT_VERIFICATION_PATH;
        intervalSeconds = DEFAULT_INTERVAL_SECONDS;
        username = null;
        token = null;
        expiresAt = null;
        _deviceCode = null;
        _pollFailures = 0;
        if (serverUrl == null) {
            state = PairingState.NO_SERVER;
            return false;
        }
        state = PairingState.REQUESTING_CODE;
        return true;
    }

    // Handles the response to POST /api/device/code, received at `now`
    // (Time.now().value(), in seconds).
    function onCodeResponse(result as ApiResult, now as Number) as Void {
        if (state != PairingState.REQUESTING_CODE) {
            return;
        }
        if (result.status == ApiStatus.NO_CONNECTION) {
            state = PairingState.NO_CONNECTION;
            return;
        }
        if (result.code == 429) {
            // The watch cannot read the Retry-After header (Connect IQ does
            // not pass response headers on), so it does not retry on its own.
            state = PairingState.RATE_LIMITED;
            return;
        }
        var deviceCode = result.stringField("device_code");
        var code = result.stringField("user_code");
        if (result.status != ApiStatus.SUCCESS || deviceCode == null || code == null) {
            state = PairingState.ERROR;
            return;
        }
        _deviceCode = deviceCode;
        userCode = code;
        var path = result.stringField("verification_path");
        if (path != null) {
            verificationPath = path;
        }
        var interval = result.numberField("interval");
        if (interval != null && interval > 0) {
            intervalSeconds = interval;
        }
        var expiresIn = result.numberField("expires_in");
        if (expiresIn != null && expiresIn > 0) {
            expiresAt = now + expiresIn;
        }
        state = PairingState.WAITING;
    }

    // Ends polling once `expires_in` has passed at `now` (seconds), without
    // waiting for the server to answer 410. Returns true when the code has
    // just expired.
    function expireIfDue(now as Number) as Boolean {
        var deadline = expiresAt;
        if (state == PairingState.WAITING && deadline != null && now >= deadline) {
            finish(PairingState.EXPIRED);
            return true;
        }
        return false;
    }

    // The body for the next POST to PairingPaths.TOKEN, or null when not polling.
    function tokenRequestBody() as Dictionary or Null {
        var deviceCode = _deviceCode;
        if (state != PairingState.WAITING || deviceCode == null) {
            return null;
        }
        return {"device_code" => deviceCode};
    }

    // Handles the response to POST /api/device/token.
    function onTokenResponse(result as ApiResult) as Void {
        if (state != PairingState.WAITING) {
            return;
        }
        var noConnection = result.status == ApiStatus.NO_CONNECTION;
        if (noConnection || result.code >= 500) {
            // The phone link drops often and a server can hiccup: only give
            // up after several failed polls in a row.
            _pollFailures += 1;
            if (_pollFailures >= MAX_POLL_FAILURES) {
                finish(noConnection ? PairingState.NO_CONNECTION : PairingState.ERROR);
            }
            return;
        }
        _pollFailures = 0;
        if (result.code == 428) {
            // authorization_pending: keep polling.
            return;
        }
        if (result.code == 400 && "slow_down".equals(result.stringField("error"))) {
            // Two polls came too close together (a delayed phone link can
            // bunch them): keep polling, and wait longer for the rest of
            // this pairing.
            intervalSeconds += SLOW_DOWN_SECONDS;
            return;
        }
        if (result.code == 410 || result.code == 404) {
            // expired_token, or unknown_device_code.
            finish(PairingState.EXPIRED);
            return;
        }
        var newToken = result.stringField("token");
        var name = result.stringField("username");
        if (result.status == ApiStatus.SUCCESS && newToken != null && name != null) {
            token = newToken;
            username = name;
            finish(PairingState.LINKED);
            return;
        }
        finish(PairingState.ERROR);
    }

    // The user backed out. Has no effect once pairing has finished.
    function cancel() as Void {
        if (isActive()) {
            finish(PairingState.CANCELLED);
        }
    }

    // True while a code is requested or the token is polled.
    function isActive() as Boolean {
        return state == PairingState.REQUESTING_CODE || state == PairingState.WAITING;
    }

    // True when the user can start again from this state.
    function canRetry() as Boolean {
        return state == PairingState.EXPIRED || state == PairingState.NO_CONNECTION
            || state == PairingState.ERROR || state == PairingState.CANCELLED
            || state == PairingState.RATE_LIMITED;
    }

    function pollDelayMs() as Number {
        return intervalSeconds * 1000;
    }

    // The code for display, split in two halves ("ABC-234") so it is easier
    // to read and type. The server ignores the dash.
    function displayCode() as String or Null {
        var code = userCode;
        if (code == null) {
            return null;
        }
        if (code.length() != 6) {
            return code;
        }
        return (code.substring(0, 3) as String) + "-" + (code.substring(3, 6) as String);
    }

    private function finish(newState as Number) as Void {
        state = newState;
        _deviceCode = null;
    }
}
