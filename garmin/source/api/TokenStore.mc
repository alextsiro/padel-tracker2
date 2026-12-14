import Toybox.Application;
import Toybox.Lang;

// Keeps the device token, the linked username and the linked user's id in
// Application.Storage. The token is a secret: never log or display it.
// Storage keys: "deviceToken", "username" and "userId". Also read by the
// glance.
(:glance)
class TokenStore {

    static function token() as String or Null {
        return readString("deviceToken");
    }

    static function username() as String or Null {
        return readString("username");
    }

    // The linked user's id (from GET /api/me), or null until it is known.
    static function userId() as Number or Null {
        var value = Application.Storage.getValue("userId");
        if (value instanceof Number) {
            return value as Number;
        }
        return null;
    }

    static function isPaired() as Boolean {
        return token() != null;
    }

    // Stores a new link. The id of an earlier account is deleted, so it is
    // never sent for the new one; AccountIdLoader fetches the new id.
    static function save(newToken as String, newUsername as String) as Void {
        Application.Storage.setValue("deviceToken", newToken);
        Application.Storage.setValue("username", newUsername);
        Application.Storage.deleteValue("userId");
    }

    static function saveUserId(id as Number) as Void {
        Application.Storage.setValue("userId", id);
    }

    static function clear() as Void {
        Application.Storage.deleteValue("deviceToken");
        Application.Storage.deleteValue("username");
        Application.Storage.deleteValue("userId");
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
