import Toybox.Graphics;
import Toybox.Lang;

// Layout maths shared by the score screens, MatchView (scoring) and
// LiveScoreView (#194, read-only): the top half is the watch wearer's team
// and the bottom half the other one. Every position is a share of the
// screen size, so the screens work on round and rectangular watches alike.
// Drawing helpers only; no state.
module ScoreLayout {

    // Heights in percent of the screen height.
    const TOP_LABEL_Y = 13;
    const TOP_POINTS_Y = 30;
    const TOP_DETAIL_Y = 44;
    const BOTTOM_DETAIL_Y = 56;
    const BOTTOM_POINTS_Y = 70;
    const BOTTOM_LABEL_Y = 87;

    // `percent` of the screen height, in pixels.
    function y(dc as Graphics.Dc, percent as Number) as Number {
        return dc.getHeight() * percent / 100;
    }

    // The grey line between the two halves; leaves the colour white.
    function drawDivider(dc as Graphics.Dc) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(2);
        dc.drawLine(width / 8, height / 2, width * 7 / 8, height / 2);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
    }

    // The largest number font that fits a quarter of the screen height;
    // letters ("AD") need a text font.
    function pointsFont(dc as Graphics.Dc, isText as Boolean) as Graphics.FontDefinition {
        if (isText) {
            return Graphics.FONT_LARGE;
        }
        if (dc.getFontHeight(Graphics.FONT_NUMBER_MEDIUM) <= dc.getHeight() / 4) {
            return Graphics.FONT_NUMBER_MEDIUM;
        }
        return Graphics.FONT_NUMBER_MILD;
    }

    // Radius of the serving dot.
    function dotRadius(dc as Graphics.Dc) as Number {
        var radius = dc.getWidth() / 40;
        return radius < 4 ? 4 : radius;
    }

    // The dot marking the serving team, left of `points` drawn centred at
    // `pointsY` in `font`.
    function drawServeDot(dc as Graphics.Dc, points as String, font as Graphics.FontDefinition, pointsY as Number) as Void {
        var radius = dotRadius(dc);
        var x = dc.getWidth() / 2 - dc.getTextWidthInPixels(points, font) / 2 - radius * 3;
        dc.fillCircle(x, pointsY, radius);
    }

    // Where a label right of `points` (drawn centred in `font`) starts,
    // mirroring the serving dot on the left.
    function rightOfPoints(dc as Graphics.Dc, points as String, font as Graphics.FontDefinition) as Number {
        return dc.getWidth() / 2 + dc.getTextWidthInPixels(points, font) / 2 + dotRadius(dc) * 2;
    }
}
