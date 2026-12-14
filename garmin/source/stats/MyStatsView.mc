import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// The My stats screen: rank, points, matches played and wins, draws and
// losses of the linked player.
class MyStatsView extends StatsView {

    function initialize(onExit as Method or Null) {
        StatsView.initialize(onExit);
    }

    function drawSummary(dc as Graphics.Dc, summary as WatchSummary, footerText as String or Null) as Void {
        drawTitle(dc, load(Rez.Strings.MenuMyStats));
        var rank = StatsFormat.rankText(summary.rank, load(Rez.Strings.StatsRank), load(Rez.Strings.StatsNoRank));
        drawLine(dc, 33, Graphics.FONT_LARGE, rank);
        drawLine(dc, 50, Graphics.FONT_SMALL, Lang.format(load(Rez.Strings.StatsPoints), [summary.points]));
        drawLine(dc, 63, Graphics.FONT_XTINY, Lang.format(load(Rez.Strings.StatsPlayed), [summary.played]));
        drawLine(dc, 73, Graphics.FONT_XTINY,
            Lang.format(load(Rez.Strings.StatsRecord), [summary.wins, summary.draws, summary.losses]));
        drawFooter(dc, footerText);
    }

    // Draws `text` centred at `percent` of the screen height.
    private function drawLine(dc as Graphics.Dc, percent as Number, font as Graphics.FontDefinition, text as String) as Void {
        dc.drawText(dc.getWidth() / 2, dc.getHeight() * percent / 100, font, text,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }
}
