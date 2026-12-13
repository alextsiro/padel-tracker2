import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Shown for menu entries whose screen does not exist yet.
class PlaceholderView extends WatchUi.View {

    private var _message as String;

    function initialize() {
        View.initialize();
        _message = WatchUi.loadResource(Rez.Strings.ComingSoon) as String;
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        dc.drawText(
            dc.getWidth() / 2,
            dc.getHeight() / 2,
            Graphics.FONT_MEDIUM,
            _message,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER
        );
    }
}
