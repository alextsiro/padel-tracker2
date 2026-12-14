import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// The Link watch screen. Only draws the state of its PairingController's
// flow; LinkWatchDelegate handles input.
class LinkWatchView extends WatchUi.View {

    var controller as PairingController;

    private var _server as String or Null;

    function initialize() {
        View.initialize();
        var server = ServerConfig.serverUrl();
        _server = server;
        controller = new PairingController(
            server == null ? null : new ApiClient(server, null),
            method(:onChange)
        );
    }

    function onShow() as Void {
        if (controller.flow.state == PairingState.IDLE) {
            controller.start();
        }
    }

    function onChange() as Void {
        WatchUi.requestUpdate();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        var flow = controller.flow;
        var code = flow.displayCode();
        if (flow.state == PairingState.WAITING && code != null) {
            drawCode(dc, code, flow.verificationPath);
            return;
        }
        drawMessage(dc, message(flow));
    }

    private function message(flow as PairingFlow) as String {
        var state = flow.state;
        if (state == PairingState.NO_SERVER) {
            return load(Rez.Strings.LinkNoServer);
        }
        if (state == PairingState.LINKED) {
            var name = flow.username;
            return Lang.format(load(Rez.Strings.LinkLinked), [name == null ? "" : name]);
        }
        if (state == PairingState.EXPIRED) {
            return load(Rez.Strings.LinkExpired);
        }
        if (state == PairingState.NO_CONNECTION) {
            return load(Rez.Strings.LinkNoConnection);
        }
        if (state == PairingState.RATE_LIMITED) {
            return load(Rez.Strings.LinkRateLimited);
        }
        if (state == PairingState.ERROR) {
            return load(Rez.Strings.LinkError);
        }
        return load(Rez.Strings.LinkRequesting);
    }

    private function drawCode(dc as Graphics.Dc, code as String, path as String) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        dc.drawText(width / 2, height * 2 / 5, Graphics.FONT_LARGE, code,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        var server = _server;
        var host = server == null ? "" : ServerConfig.displayHost(server);
        var text = Lang.format(load(Rez.Strings.LinkOpen), [host + path]);
        var areaWidth = width * 4 / 5;
        var areaHeight = height / 4;
        var fitted = Graphics.fitTextToArea(text, Graphics.FONT_XTINY, areaWidth, areaHeight, true);
        dc.drawText(width / 2, height * 2 / 3, Graphics.FONT_XTINY, fitted,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    private function drawMessage(dc as Graphics.Dc, text as String) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        var fitted = Graphics.fitTextToArea(text, Graphics.FONT_SMALL, width * 3 / 4, height * 3 / 5, true);
        dc.drawText(width / 2, height / 2, Graphics.FONT_SMALL, fitted,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    private function load(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }
}
