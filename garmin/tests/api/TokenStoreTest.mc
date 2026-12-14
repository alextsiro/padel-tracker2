import Toybox.Lang;
import Toybox.Test;

(:test)
function tokenStoreSavesAndClearsTheSession(logger as Test.Logger) as Boolean {
    var saved = new StoredSession();
    TokenStore.save("test-token", "ana");
    Test.assert(TokenStore.isPaired());
    Test.assert("test-token".equals(TokenStore.token()));
    Test.assert("ana".equals(TokenStore.username()));
    TokenStore.clear();
    Test.assert(!TokenStore.isPaired());
    Test.assert(TokenStore.token() == null);
    Test.assert(TokenStore.username() == null);
    saved.restore();
    return true;
}
