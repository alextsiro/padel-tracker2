import Toybox.Application;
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

(:test)
function serverConfigDisplayHostDropsTheScheme(logger as Test.Logger) as Boolean {
    Test.assert("padel.example.com".equals(ServerConfig.displayHost("https://padel.example.com")));
    Test.assert("localhost:3000".equals(ServerConfig.displayHost("http://localhost:3000")));
    Test.assert("padel.example.com".equals(ServerConfig.displayHost("padel.example.com")));
    Test.assert("https://".equals(ServerConfig.displayHost("https://")));
    return true;
}

(:test)
function serverConfigServerUrlReadsTheSetting(logger as Test.Logger) as Boolean {
    var previous = Application.Properties.getValue("serverUrl");
    Application.Properties.setValue("serverUrl", "https://padel.example.com/");
    Test.assert("https://padel.example.com".equals(ServerConfig.serverUrl()));
    Application.Properties.setValue("serverUrl", "");
    Test.assert(ServerConfig.serverUrl() == null);
    Application.Properties.setValue("serverUrl", previous instanceof String ? previous as String : "");
    return true;
}
