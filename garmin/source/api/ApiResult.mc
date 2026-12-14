import Toybox.Lang;

// One API response: the raw response code, what it means (an ApiStatus
// value) and the JSON body when it is an object.
class ApiResult {

    var code as Number;
    var status as Number;
    var data as Dictionary or Null;

    function initialize(responseCode as Number, body as Object or Null) {
        code = responseCode;
        status = ApiStatus.fromResponseCode(responseCode);
        data = body instanceof Dictionary ? body as Dictionary : null;
    }

    // The string at `key` in the body, or null when it is missing or not a
    // non-empty string.
    function stringField(key as String) as String or Null {
        var body = data;
        if (body == null) {
            return null;
        }
        var value = body.get(key);
        if (value instanceof String && (value as String).length() > 0) {
            return value as String;
        }
        return null;
    }

    // The number at `key` in the body, or null when it is missing or not a
    // whole number.
    function numberField(key as String) as Number or Null {
        var body = data;
        if (body == null) {
            return null;
        }
        var value = body.get(key);
        if (value instanceof Number) {
            return value as Number;
        }
        return null;
    }
}
