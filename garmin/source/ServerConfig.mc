import Toybox.Application;
import Toybox.Lang;

// Reads the API base URL from the `serverUrl` setting (editable in Garmin
// Connect). Holds no WatchUi code so it can be unit-tested.
class ServerConfig {

    // The configured server URL, or null when it has not been set.
    static function serverUrl() as String or Null {
        return normalize(Application.Properties.getValue("serverUrl"));
    }

    // Returns the value without trailing slashes, so paths such as
    // "/api/watch/summary" can be appended. Returns null for anything that is
    // not a non-empty string.
    static function normalize(value as Object or Null) as String or Null {
        if (!(value instanceof String)) {
            return null;
        }
        var url = value as String;
        while (url.length() > 0 && (url.substring(url.length() - 1, url.length()) as String).equals("/")) {
            url = url.substring(0, url.length() - 1) as String;
        }
        if (url.length() == 0) {
            return null;
        }
        return url;
    }
}
