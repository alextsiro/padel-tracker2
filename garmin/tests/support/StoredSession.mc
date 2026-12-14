import Toybox.Lang;

// Saves the token and username in storage before a test and puts them back
// afterwards, so tests do not unlink a simulator that was linked.
(:test)
class StoredSession {

    private var _token as String or Null;
    private var _username as String or Null;

    function initialize() {
        _token = TokenStore.token();
        _username = TokenStore.username();
    }

    function restore() as Void {
        var token = _token;
        var username = _username;
        if (token != null && username != null) {
            TokenStore.save(token, username);
        } else {
            TokenStore.clear();
        }
    }
}
