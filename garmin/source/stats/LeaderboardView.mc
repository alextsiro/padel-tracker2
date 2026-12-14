import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// The Leaderboard screen: the top of the leaderboard as a list that
// scrolls with up and down (or swipes), the linked player's row highlighted.
class LeaderboardView extends StatsView {

    private var _offset as Number;
    private var _count as Number;
    private var _visible as Number;
    // Whether the list has been scrolled to the linked player's row once.
    private var _positioned as Boolean;

    function initialize(onExit as Method or Null) {
        StatsView.initialize(onExit);
        _offset = 0;
        _count = 0;
        _visible = 1;
        _positioned = false;
    }

    function drawSummary(dc as Graphics.Dc, summary as WatchSummary, footerText as String or Null) as Void {
        drawTitle(dc, load(Rez.Strings.MenuLeaderboard));
        var entries = summary.top;
        _count = entries.size();
        if (_count == 0) {
            drawMessage(dc, load(Rez.Strings.StatsEmpty));
            drawFooter(dc, footerText);
            return;
        }
        var width = dc.getWidth();
        var height = dc.getHeight();
        var font = Graphics.FONT_XTINY;
        var rowHeight = dc.getFontHeight(font) + 2;
        var top = height * 20 / 100;
        var visible = (height * 78 / 100 - top) / rowHeight;
        _visible = visible < 1 ? 1 : visible;
        var mine = summary.myIndex(TokenStore.username());
        if (!_positioned) {
            _offset = StatsFormat.offsetShowing(mine, _count, _visible);
            _positioned = true;
        }
        _offset = StatsFormat.clampOffset(_offset, _count, _visible);
        var template = load(Rez.Strings.StatsRow);
        for (var row = 0; row < _visible && _offset + row < _count; row++) {
            var index = _offset + row;
            var entry = entries[index];
            var y = top + row * rowHeight;
            if (index == mine) {
                dc.setColor(Graphics.COLOR_DK_GREEN, Graphics.COLOR_DK_GREEN);
                dc.fillRectangle(0, y, width, rowHeight);
            }
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            var text = Lang.format(template, [entry.rank, entry.name, entry.points]);
            dc.drawText(width / 2, y + rowHeight / 2, font, text,
                Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        drawFooter(dc, footerText);
    }

    function scroll(step as Number) as Void {
        var offset = StatsFormat.clampOffset(_offset + step, _count, _visible);
        if (offset != _offset) {
            _offset = offset;
            WatchUi.requestUpdate();
        }
    }
}
