import Toybox.Lang;

// Saves the token, username and user id in storage before a test and puts them back
// afterwards, so tests do not unlink a simulator that was linked.
(:test)
class StoredSession {

    private var _token as String or Null;
    private var _username as String or Null;
    private var _userId as Number or Null;

    function initialize() {
        _token = TokenStore.token();
        _username = TokenStore.username();
        _userId = TokenStore.userId();
    }

    function restore() as Void {
        var token = _token;
        var username = _username;
        var userId = _userId;
        if (token != null && username != null) {
            TokenStore.save(token, username);
            if (userId != null) {
                TokenStore.saveUserId(userId);
            }
        } else {
            TokenStore.clear();
        }
    }
}
