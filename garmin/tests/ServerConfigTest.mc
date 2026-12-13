import Toybox.Lang;
import Toybox.Test;

(:test)
function serverConfigKeepsAUrlWithoutTrailingSlash(logger as Test.Logger) as Boolean {
    Test.assert("https://padel.example.com".equals(ServerConfig.normalize("https://padel.example.com")));
    return true;
}

(:test)
function serverConfigStripsTrailingSlashes(logger as Test.Logger) as Boolean {
    Test.assert("https://padel.example.com".equals(ServerConfig.normalize("https://padel.example.com//")));
    return true;
}

(:test)
function serverConfigTreatsAnEmptyOrMissingValueAsUnset(logger as Test.Logger) as Boolean {
    Test.assert(ServerConfig.normalize("") == null);
    Test.assert(ServerConfig.normalize("/") == null);
    Test.assert(ServerConfig.normalize(null) == null);
    Test.assert(ServerConfig.normalize(42) == null);
    return true;
}
