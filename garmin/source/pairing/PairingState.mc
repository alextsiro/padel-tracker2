import Toybox.Lang;

// The states of the Link watch screen (see PairingFlow).
module PairingState {

    // Nothing started yet.
    const IDLE = 0;
    // The `serverUrl` setting is empty.
    const NO_SERVER = 1;
    // Waiting for POST /api/device/code.
    const REQUESTING_CODE = 2;
    // Showing the code and polling POST /api/device/token (pending).
    const WAITING = 3;
    // The token arrived: the watch is linked.
    const LINKED = 4;
    // The code expired or the server no longer knows it.
    const EXPIRED = 5;
    // The user backed out.
    const CANCELLED = 6;
    // The phone or network could not be reached.
    const NO_CONNECTION = 7;
    // The server answered with an unexpected status or body.
    const ERROR = 8;
    // POST /api/device/code answered 429: too many codes from this network.
    const RATE_LIMITED = 9;
}
