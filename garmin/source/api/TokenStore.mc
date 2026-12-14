import Toybox.Application;
import Toybox.Lang;

// Keeps the device token and the linked username in Application.Storage.
// The token is a secret: never log or display it. Storage keys:
// "deviceToken" and "username". Also read by the glance.
(:glance)
class TokenStore {

    static function token() as String or Null {
        return readString("deviceToken");
    }

    static function username() as String or Null {
        return readString("username");
    }

    static function isPaired() as Boolean {
        return token() != null;
    }

    static function save(newToken as String, newUsername as String) as Void {
        Application.Storage.setValue("deviceToken", newToken);
        Application.Storage.setValue("username", newUsername);
    }

    static function clear() as Void {
        Application.Storage.deleteValue("deviceToken");
        Application.Storage.deleteValue("username");
    }

    // The non-empty string stored at `key`, or null.
    static function readString(key as String) as String or Null {
        var value = Application.Storage.getValue(key);
        if (value instanceof String && (value as String).length() > 0) {
            return value as String;
        }
        return null;
    }
}
