import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// A screen with one message: "Coming soon" for menu entries whose screen
// does not exist yet, or another message from resources.
class PlaceholderView extends WatchUi.View {

    private var _message as String;

    function initialize(message as ResourceId) {
        View.initialize();
        _message = WatchUi.loadResource(message) as String;
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        dc.drawText(
            dc.getWidth() / 2,
            dc.getHeight() / 2,
            Graphics.FONT_MEDIUM,
            Graphics.fitTextToArea(_message, Graphics.FONT_MEDIUM, dc.getWidth() * 3 / 4, dc.getHeight() * 3 / 5, true),
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER
        );
    }
}
