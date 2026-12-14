import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Time;
import Toybox.WatchUi;

// Shared base of the Leaderboard and My stats screens. Draws the state of
// its StatsController's flow: a message while nothing can be shown,
// otherwise the summary (drawSummary, overridden by each screen) with the
// age of a cached one underneath. StatsDelegate handles input.
class StatsView extends WatchUi.View {

    var controller as StatsController;

    // `onExit` is passed to the Link watch screen this one may open.
    function initialize(onExit as Method or Null) {
        View.initialize();
        var server = ServerConfig.serverUrl();
        controller = new StatsController(
            server == null ? null : new ApiClient(server, new LinkWatchScreen(onExit).method(:onUnauthorized)),
            method(:onChange)
        );
    }

    function onShow() as Void {
        // Also after returning from Link watch.
        var state = controller.flow.state;
        if (state == StatsState.IDLE || state == StatsState.UNPAIRED) {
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
        var summary = flow.summary;
        if (summary == null || flow.state == StatsState.UNPAIRED) {
            drawMessage(dc, message(flow.state));
            return;
        }
        drawSummary(dc, summary, footerFor(flow));
    }

    // Draws `summary` and `footerText` (null when there is none). Overridden.
    function drawSummary(dc as Graphics.Dc, summary as WatchSummary, footerText as String or Null) as Void {
    }

    // Moves a list by `step` rows. Overridden by screens that scroll.
    function scroll(step as Number) as Void {
    }

    function drawTitle(dc as Graphics.Dc, title as String) as Void {
        dc.drawText(dc.getWidth() / 2, dc.getHeight() * 12 / 100, Graphics.FONT_XTINY, title,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    function drawFooter(dc as Graphics.Dc, footerText as String or Null) as Void {
        if (footerText == null) {
            return;
        }
        var width = dc.getWidth();
        var height = dc.getHeight();
        var fitted = Graphics.fitTextToArea(footerText, Graphics.FONT_XTINY, width * 3 / 5, height / 8, true);
        dc.drawText(width / 2, height * 87 / 100, Graphics.FONT_XTINY, fitted,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    function drawMessage(dc as Graphics.Dc, text as String) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        var fitted = Graphics.fitTextToArea(text, Graphics.FONT_SMALL, width * 3 / 4, height * 3 / 5, true);
        dc.drawText(width / 2, height / 2, Graphics.FONT_SMALL, fitted,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    function load(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }

    private function message(state as Number) as String {
        if (state == StatsState.UNPAIRED) {
            return load(Rez.Strings.StatsUnpaired);
        }
        if (state == StatsState.NO_SERVER) {
            return load(Rez.Strings.LinkNoServer);
        }
        if (state == StatsState.NO_CONNECTION) {
            return load(Rez.Strings.LinkNoConnection);
        }
        if (state == StatsState.ERROR) {
            return load(Rez.Strings.LinkError);
        }
        return load(Rez.Strings.StatsLoading);
    }

    // "Updating..." while loading, the age of a cached summary, or null for
    // a fresh one.
    private function footerFor(flow as SummaryFlow) as String or Null {
        if (flow.state == StatsState.LOADED) {
            return null;
        }
        if (flow.state == StatsState.LOADING) {
            return load(Rez.Strings.StatsUpdating);
        }
        var age = flow.ageSeconds(Time.now().value());
        if (age == null) {
            return null;
        }
        return StatsFormat.ageText(age, [
            load(Rez.Strings.StatsAgeNow),
            load(Rez.Strings.StatsAgeMinutes),
            load(Rez.Strings.StatsAgeHours),
            load(Rez.Strings.StatsAgeDays)
        ] as Array<String>);
    }
}
