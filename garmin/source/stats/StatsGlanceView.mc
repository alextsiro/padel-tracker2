import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// The glance (on devices that have glances): rank and points from the last
// cached summary. A glance cannot make web requests, so it always shows the
// cache, which the Leaderboard and My stats screens refresh.
(:glance)
class StatsGlanceView extends WatchUi.GlanceView {

    function initialize() {
        GlanceView.initialize();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        var height = dc.getHeight();
        var justify = Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER;
        dc.drawText(0, height / 4, Graphics.FONT_TINY, load(Rez.Strings.GlanceTitle), justify);
        dc.drawText(0, height * 3 / 4, Graphics.FONT_TINY, line(), justify);
    }

    private function line() as String {
        if (!TokenStore.isPaired()) {
            return load(Rez.Strings.GlanceLink);
        }
        var summary = SummaryCache.load(TokenStore.username());
        if (summary == null) {
            return load(Rez.Strings.GlanceNoStats);
        }
        var rank = StatsFormat.rankText(summary.rank, load(Rez.Strings.StatsRank), load(Rez.Strings.StatsNoRank));
        var points = Lang.format(load(Rez.Strings.StatsPoints), [summary.points]);
        return Lang.format(load(Rez.Strings.GlanceStats), [rank, points]);
    }

    private function load(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }
}
