import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// The match screen. Only draws its MatchController's match; MatchDelegate
// handles input. While playing, the top half is "Us" and the bottom half
// "Them": each shows its points in large type, its games in the current set
// and its sets won, and a dot marks the serving team. Once the match is
// over it shows the result. White on black for contrast on MIP and AMOLED
// screens; every position is a share of the screen size.
class MatchView extends WatchUi.View {

    private var _controller as MatchController;

    function initialize(controller as MatchController) {
        View.initialize();
        _controller = controller;
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        if (_controller.isOver()) {
            drawResult(dc);
        } else {
            drawScore(dc);
        }
    }

    private function drawScore(dc as Graphics.Dc) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        var match = _controller.match;

        dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(2);
        dc.drawLine(width / 8, height / 2, width * 7 / 8, height / 2);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);

        drawTeam(dc, match, MatchTeam.US, load(Rez.Strings.TeamUs), height * 13 / 100, height * 30 / 100, height * 44 / 100);
        drawTeam(dc, match, MatchTeam.THEM, load(Rez.Strings.TeamThem), height * 87 / 100, height * 70 / 100, height * 56 / 100);
    }

    private function drawTeam(dc as Graphics.Dc, match as PadelMatch, team as Number, label as String,
            labelY as Number, pointsY as Number, detailY as Number) as Void {
        var width = dc.getWidth();
        var center = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;

        dc.drawText(width / 2, labelY, Graphics.FONT_XTINY, label, center);

        var points = ScoreFormat.points(match, team, load(Rez.Strings.ScoreAdvantage));
        var advantage = match.advantage();
        var font = pointsFont(dc, advantage != null && advantage == team);
        dc.drawText(width / 2, pointsY, font, points, center);

        if (match.server() == team) {
            var radius = width / 40;
            if (radius < 4) {
                radius = 4;
            }
            var x = width / 2 - dc.getTextWidthInPixels(points, font) / 2 - radius * 3;
            dc.fillCircle(x, pointsY, radius);
        }

        var detail = match.isTieBreak()
            ? Lang.format(load(Rez.Strings.ScoreTieBreak), [match.sets(team)])
            : Lang.format(load(Rez.Strings.ScoreGamesSets), [match.games(team), match.sets(team)]);
        dc.drawText(width / 2, detailY, Graphics.FONT_XTINY, detail, center);
    }

    // The largest number font that fits a quarter of the screen height;
    // letters ("AD") need a text font.
    private function pointsFont(dc as Graphics.Dc, isText as Boolean) as Graphics.FontDefinition {
        if (isText) {
            return Graphics.FONT_LARGE;
        }
        if (dc.getFontHeight(Graphics.FONT_NUMBER_MEDIUM) <= dc.getHeight() / 4) {
            return Graphics.FONT_NUMBER_MEDIUM;
        }
        return Graphics.FONT_NUMBER_MILD;
    }

    private function drawResult(dc as Graphics.Dc) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        var match = _controller.match;
        var center = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;

        var winner = match.winner();
        var title = Rez.Strings.ResultEnded;
        if (winner != null) {
            title = winner == MatchTeam.US ? Rez.Strings.ResultWeWon : Rez.Strings.ResultTheyWon;
        }
        dc.drawText(width / 2, height * 24 / 100, Graphics.FONT_MEDIUM, load(title), center);

        var sets = ScoreFormat.pair(match.sets(MatchTeam.US), match.sets(MatchTeam.THEM));
        dc.drawText(width / 2, height * 43 / 100, Graphics.FONT_LARGE, sets, center);

        var games = ScoreFormat.setGames(match, true);
        var fitted = Graphics.fitTextToArea(games, Graphics.FONT_SMALL, width * 4 / 5, height / 6, true);
        dc.drawText(width / 2, height * 60 / 100, Graphics.FONT_SMALL, fitted, center);

        var hint = Graphics.fitTextToArea(load(Rez.Strings.ResultHint), Graphics.FONT_XTINY, width * 3 / 5, height / 6, true);
        dc.drawText(width / 2, height * 78 / 100, Graphics.FONT_XTINY, hint, center);
    }

    private function load(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }
}
