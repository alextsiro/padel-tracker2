import Toybox.Lang;

// What an API response means for the app, whatever the exact HTTP code.
// Holds no WatchUi code so it can be unit-tested.
module ApiStatus {

    const SUCCESS = 0;
    // 401: the token is missing, expired or revoked.
    const UNAUTHORIZED = 1;
    // A negative Connect IQ response code: no phone, no Bluetooth, no
    // network, a timeout, or a body the watch could not read.
    const NO_CONNECTION = 2;
    // Any other HTTP status.
    const SERVER_ERROR = 3;

    function fromResponseCode(code as Number) as Number {
        if (code < 0) {
            return NO_CONNECTION;
        }
        if (code >= 200 && code < 300) {
            return SUCCESS;
        }
        if (code == 401) {
            return UNAUTHORIZED;
        }
        return SERVER_ERROR;
    }
}
