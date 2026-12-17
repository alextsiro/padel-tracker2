import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// The read-only live score screen (#194): the score of a match scored on
// another player's watch. Only draws its LiveScoreController's flow;
// LiveScoreDelegate handles input. Laid out like MatchView (ScoreLayout):
// the viewer's team on top, the other team below, each with its points in
// large type, games and sets, and a dot next to the serving team. A LIVE
// marker on top (red while live) and a status line at the bottom ("View only", "Not current,
// retrying...") tell it apart from the scoring screen. A finished match
// shows its final result in sets (the scorer's watch resets games after
// each set, so the last set's games are not sent).
class LiveScoreView extends WatchUi.View {

    var controller as LiveScoreController;

    private var _matchId as Number;

    function initialize(matchId as Number) {
        View.initialize();
        _matchId = matchId;
        controller = newController();
    }

    // Starts asking the first time the screen shows. After it was hidden,
    // resumes with a new client: a kept score is shown as not current until
    // a fresh one arrives, and a finished or ended match is not asked again.
    // When the account was forgotten or changed while hidden, returns to the
    // main menu.
    function onShow() as Void {
        if (controller.flow.state == LiveScoreState.IDLE) {
            controller.start();
        } else if (!controller.resume(newClient())) {
            WatchUi.popView(WatchUi.SLIDE_RIGHT);
        }
    }

    // Another screen covers this one, or it is popped: stop the timer and
    // any request, keeping the last score (LiveScoreController.pause()).
    function onHide() as Void {
        controller.pause();
    }

    // Stops the timer and any request (LiveScoreController.cancel()).
    function close() as Void {
        controller.cancel();
    }

    function onChange() as Void {
        WatchUi.requestUpdate();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        var flow = controller.flow;
        var state = flow.state;
        var score = flow.score;
        drawMarker(dc, state == LiveScoreState.LIVE);
        if (score != null && state == LiveScoreState.FINISHED) {
            drawFinal(dc, score);
        } else if (score != null && (state == LiveScoreState.LIVE || state == LiveScoreState.OFFLINE
                || state == LiveScoreState.LOADING)) {
            drawScore(dc, score, status(state));
        } else {
            drawMessage(dc, message(state));
        }
    }

    private function newController() as LiveScoreController {
        return new LiveScoreController(newClient(), _matchId, method(:onChange));
    }

    // A client whose 401 handler returns to the main menu; null without a
    // server URL.
    private function newClient() as ApiClient or Null {
        var server = ServerConfig.serverUrl();
        return server == null ? null : new ApiClient(server, new LiveScoreScreen().method(:onUnauthorized));
    }

    // "LIVE" on top: red while the score shown is live, grey otherwise
    // (loading, not current, finished, ended, a message).
    private function drawMarker(dc as Graphics.Dc, live as Boolean) as Void {
        dc.setColor(live ? Graphics.COLOR_RED : Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(dc.getWidth() / 2, ScoreLayout.y(dc, ScoreLayout.TOP_LABEL_Y), Graphics.FONT_XTINY,
            load(Rez.Strings.LiveMarker), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
    }

    private function drawScore(dc as Graphics.Dc, score as LiveScore, statusText as String) as Void {
        ScoreLayout.drawDivider(dc);
        drawTeam(dc, score, MatchTeam.US, load(Rez.Strings.TeamUs), ScoreLayout.TOP_POINTS_Y, ScoreLayout.TOP_DETAIL_Y);
        drawTeam(dc, score, MatchTeam.THEM, load(Rez.Strings.TeamThem), ScoreLayout.BOTTOM_POINTS_Y, ScoreLayout.BOTTOM_DETAIL_Y);
        drawStatus(dc, statusText);
    }

    // One team: points (team label right of them, serving dot left of
    // them) and games and sets underneath. The `*Y` values are percentages
    // of the screen height.
    private function drawTeam(dc as Graphics.Dc, score as LiveScore, team as Number, label as String,
            pointsY as Number, detailY as Number) as Void {
        var width = dc.getWidth();
        var center = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;

        var points = score.isAdvantage(team) ? load(Rez.Strings.ScoreAdvantage) : score.points[team];
        var font = ScoreLayout.pointsFont(dc, !score.hasNumericPoints(team));
        var y = ScoreLayout.y(dc, pointsY);
        dc.drawText(width / 2, y, font, points, center);
        if (score.server == team) {
            ScoreLayout.drawServeDot(dc, points, font, y);
        }

        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(ScoreLayout.rightOfPoints(dc, points, font), y, Graphics.FONT_XTINY, label,
            Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);

        var detail = score.tieBreak
            ? Lang.format(load(Rez.Strings.ScoreTieBreak), [score.sets[team]])
            : Lang.format(load(Rez.Strings.ScoreGamesSets), [score.games[team], score.sets[team]]);
        dc.drawText(width / 2, ScoreLayout.y(dc, detailY), Graphics.FONT_XTINY, detail, center);
    }

    // The final result: who won, and the sets ("2-1") in large type.
    private function drawFinal(dc as Graphics.Dc, score as LiveScore) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        var center = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;

        var winner = score.winner();
        if (winner != null) {
            var title = winner == MatchTeam.US ? Rez.Strings.ResultWeWon : Rez.Strings.ResultTheyWon;
            dc.drawText(width / 2, height * 30 / 100, Graphics.FONT_MEDIUM, load(title), center);
        }
        var sets = ScoreFormat.pair(score.sets[MatchTeam.US], score.sets[MatchTeam.THEM]);
        dc.drawText(width / 2, height * 50 / 100, Graphics.FONT_LARGE, sets, center);
        dc.drawText(width / 2, height * 68 / 100, Graphics.FONT_SMALL, load(Rez.Strings.LiveFinal), center);
        drawStatus(dc, load(Rez.Strings.LiveViewOnly));
    }

    private function drawStatus(dc as Graphics.Dc, text as String) as Void {
        var width = dc.getWidth();
        var fitted = Graphics.fitTextToArea(text, Graphics.FONT_XTINY, width * 3 / 5, dc.getHeight() / 8, true);
        dc.drawText(width / 2, ScoreLayout.y(dc, ScoreLayout.BOTTOM_LABEL_Y), Graphics.FONT_XTINY, fitted,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    private function drawMessage(dc as Graphics.Dc, text as String) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        var fitted = Graphics.fitTextToArea(text, Graphics.FONT_SMALL, width * 3 / 4, height * 3 / 5, true);
        dc.drawText(width / 2, height / 2, Graphics.FONT_SMALL, fitted,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // The status line under a score that is shown.
    private function status(state as Number) as String {
        if (state == LiveScoreState.OFFLINE) {
            return load(Rez.Strings.LiveStale);
        }
        if (state == LiveScoreState.LOADING) {
            return load(Rez.Strings.StatsUpdating);
        }
        return load(Rez.Strings.LiveViewOnly);
    }

    // The message shown when there is no score to draw.
    private function message(state as Number) as String {
        if (state == LiveScoreState.OFFLINE) {
            return load(Rez.Strings.LiveConnectionLost);
        }
        if (state == LiveScoreState.ENDED) {
            return load(Rez.Strings.LiveEnded);
        }
        if (state == LiveScoreState.UNPAIRED) {
            return load(Rez.Strings.LiveUnpaired);
        }
        if (state == LiveScoreState.NO_SERVER) {
            return load(Rez.Strings.LinkNoServer);
        }
        return load(Rez.Strings.LiveLoading);
    }

    private function load(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }
}
