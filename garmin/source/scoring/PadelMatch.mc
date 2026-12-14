import Toybox.Lang;

// Scores a padel match point by point, without any UI or network code, so it
// can be unit-tested. Teams are 0 and 1.
//
// Rules: points go 0, 15, 30, 40, game. At 40-40 the match either plays
// advantage (deuce, advantage, game) or golden point (the next point wins),
// chosen at the start. A set is won at 6 games with a 2-game lead; at 6-6 a
// tie-break to 7 points with a 2-point lead decides it (the set counts 7-6).
// The match is best of 3 sets, or best of 1.
//
// Service changes after every game. In a tie-break the team due to serve
// serves the first point, then service changes after the first point and
// every two points after that; the next set starts with the other team.
//
// Every point won is kept in order. undo() removes the last one and replays
// the rest from the start, so undo is unlimited, and toDictionary() only has
// to store the match options and that list.
class PadelMatch {

    private var mBestOf as Number;
    private var mGoldenPoint as Boolean;
    private var mFirstServer as Number;

    // Points won, in order (team numbers).
    private var mHistory as Array<Number>;

    // Points in the current game, or in the tie-break.
    private var mPoints as Array<Number>;
    // Games in the current set.
    private var mGames as Array<Number>;
    // Sets won by each team.
    private var mSetsWon as Array<Number>;
    // Games of every completed set, for example [[6, 4], [7, 6]].
    private var mCompletedSets as Array<Array<Number>>;
    private var mServer as Number;
    private var mTieBreak as Boolean;
    private var mTieBreakFirstServer as Number;
    private var mWinner as Number or Null;

    // bestOfSets: 1 or 3 (anything else means 3). goldenPoint: true for golden
    // point at 40-40, false for advantage. firstServer: the team serving the
    // first game (0 or 1; anything else means 0).
    function initialize(bestOfSets as Number, goldenPoint as Boolean, firstServer as Number) {
        mBestOf = bestOfSets == 1 ? 1 : 3;
        mGoldenPoint = goldenPoint;
        mFirstServer = firstServer == 1 ? 1 : 0;
        mHistory = [] as Array<Number>;
        mPoints = [0, 0] as Array<Number>;
        mGames = [0, 0] as Array<Number>;
        mSetsWon = [0, 0] as Array<Number>;
        mCompletedSets = [] as Array<Array<Number>>;
        mServer = mFirstServer;
        mTieBreak = false;
        mTieBreakFirstServer = mFirstServer;
        mWinner = null;
    }

    // Records a point for the team. Returns false, and changes nothing, when
    // the team is not 0 or 1 or the match is already finished.
    function pointWonBy(team as Number) as Boolean {
        if ((team != 0 && team != 1) || mWinner != null) {
            return false;
        }
        mHistory.add(team);
        applyPoint(team);
        return true;
    }

    // Takes back the last point. Returns false when no point has been played.
    function undo() as Boolean {
        var count = mHistory.size();
        if (count == 0) {
            return false;
        }
        var replay = mHistory.slice(0, count - 1);
        resetScore();
        mHistory = replay;
        for (var i = 0; i < replay.size(); i++) {
            applyPoint(replay[i]);
        }
        return true;
    }

    function isFinished() as Boolean {
        return mWinner != null;
    }

    // The winning team, or null while the match is being played.
    function winner() as Number or Null {
        return mWinner;
    }

    // "sets": sets won per team, for example [2, 1].
    // "games": the games of each completed set, for example [[6, 4], [3, 6], [7, 6]].
    // A set still being played is not included; see games().
    function result() as Dictionary<String, Array<Number> or Array<Array<Number>>> {
        var setGames = [] as Array<Array<Number>>;
        for (var i = 0; i < mCompletedSets.size(); i++) {
            var done = mCompletedSets[i];
            setGames.add([done[0], done[1]] as Array<Number>);
        }
        return {
            "sets" => [mSetsWon[0], mSetsWon[1]] as Array<Number>,
            "games" => setGames
        } as Dictionary<String, Array<Number> or Array<Array<Number>>>;
    }

    // Raw points won by the team in the current game or tie-break.
    function points(team as Number) as Number {
        return mPoints[team];
    }

    // The point score to show for the team: 0, 15, 30 or 40 in a game (40 for
    // both teams at deuce and advantage; see advantage()), or the tie-break
    // points during a tie-break.
    function pointScore(team as Number) as Number {
        var p = mPoints[team];
        if (mTieBreak) {
            return p;
        }
        if (p >= 3) {
            return 40;
        }
        return p * 15;
    }

    // True at 40-40 in a game (also when golden point decides it).
    function isDeuce() as Boolean {
        return !mTieBreak && mPoints[0] >= 3 && mPoints[0] == mPoints[1];
    }

    // The team with advantage, or null when no team has it.
    function advantage() as Number or Null {
        if (mTieBreak || mGoldenPoint || mPoints[0] < 3 || mPoints[1] < 3 || mPoints[0] == mPoints[1]) {
            return null;
        }
        return mPoints[0] > mPoints[1] ? 0 : 1;
    }

    // Games won by the team in the current set.
    function games(team as Number) as Number {
        return mGames[team];
    }

    // Sets won by the team.
    function sets(team as Number) as Number {
        return mSetsWon[team];
    }

    // The team serving the next point.
    function server() as Number {
        return mServer;
    }

    function isTieBreak() as Boolean {
        return mTieBreak;
    }

    function isGoldenPoint() as Boolean {
        return mGoldenPoint;
    }

    function bestOf() as Number {
        return mBestOf;
    }

    // Number of points played (and undoable).
    function pointCount() as Number {
        return mHistory.size();
    }

    // The match as a Dictionary of Strings, Numbers and an Array of Numbers,
    // for Application.Storage. fromDictionary() rebuilds it.
    function toDictionary() as Dictionary<String, Number or Array<Number>> {
        return {
            "v" => 1,
            "bestOf" => mBestOf,
            "golden" => mGoldenPoint ? 1 : 0,
            "firstServer" => mFirstServer,
            "points" => mHistory.slice(0, null)
        } as Dictionary<String, Number or Array<Number>>;
    }

    // Rebuilds a match saved with toDictionary(). Returns null when the data
    // is missing, from another version or not a valid match.
    static function fromDictionary(data as Object or Null) as PadelMatch or Null {
        if (!(data instanceof Dictionary)) {
            return null;
        }
        var dict = data as Dictionary;
        var savedVersion = dict.get("v");
        var savedBestOf = dict.get("bestOf");
        var savedGolden = dict.get("golden");
        var savedFirstServer = dict.get("firstServer");
        var savedPoints = dict.get("points");
        if (!(savedVersion instanceof Number) || (savedVersion as Number) != 1) {
            return null;
        }
        if (!(savedBestOf instanceof Number) || ((savedBestOf as Number) != 1 && (savedBestOf as Number) != 3)) {
            return null;
        }
        if (!(savedGolden instanceof Number) || ((savedGolden as Number) != 0 && (savedGolden as Number) != 1)) {
            return null;
        }
        if (!(savedFirstServer instanceof Number) || ((savedFirstServer as Number) != 0 && (savedFirstServer as Number) != 1)) {
            return null;
        }
        if (!(savedPoints instanceof Array)) {
            return null;
        }
        var match = new PadelMatch(savedBestOf as Number, (savedGolden as Number) == 1, savedFirstServer as Number);
        var list = savedPoints as Array;
        for (var i = 0; i < list.size(); i++) {
            var team = list[i];
            if (!(team instanceof Number) || !match.pointWonBy(team as Number)) {
                return null;
            }
        }
        return match;
    }

    // Back to 0-0 in the first set, with no points played.
    private function resetScore() as Void {
        mHistory = [] as Array<Number>;
        mPoints = [0, 0] as Array<Number>;
        mGames = [0, 0] as Array<Number>;
        mSetsWon = [0, 0] as Array<Number>;
        mCompletedSets = [] as Array<Array<Number>>;
        mServer = mFirstServer;
        mTieBreak = false;
        mTieBreakFirstServer = mFirstServer;
        mWinner = null;
    }

    private function applyPoint(team as Number) as Void {
        var other = 1 - team;
        mPoints[team] = mPoints[team] + 1;
        if (mTieBreak) {
            if (mPoints[team] >= 7 && mPoints[team] - mPoints[other] >= 2) {
                mGames[team] = mGames[team] + 1;
                mServer = 1 - mTieBreakFirstServer;
                finishSet(team);
            } else {
                mServer = tieBreakServer(mPoints[0] + mPoints[1]);
            }
            return;
        }
        // Golden point: the first to 4 points wins. Advantage: 4 points and a
        // 2-point lead.
        if (mPoints[team] >= 4 && (mGoldenPoint || mPoints[team] - mPoints[other] >= 2)) {
            winGame(team);
        }
    }

    private function winGame(team as Number) as Void {
        var other = 1 - team;
        mPoints = [0, 0] as Array<Number>;
        mGames[team] = mGames[team] + 1;
        mServer = 1 - mServer;
        if (mGames[team] >= 6 && mGames[team] - mGames[other] >= 2) {
            finishSet(team);
        } else if (mGames[0] == 6 && mGames[1] == 6) {
            mTieBreak = true;
            mTieBreakFirstServer = mServer;
        }
    }

    private function finishSet(team as Number) as Void {
        mCompletedSets.add([mGames[0], mGames[1]] as Array<Number>);
        mSetsWon[team] = mSetsWon[team] + 1;
        mPoints = [0, 0] as Array<Number>;
        mGames = [0, 0] as Array<Number>;
        mTieBreak = false;
        if (mSetsWon[team] * 2 > mBestOf) {
            mWinner = team;
        }
    }

    // The server of the tie-break point after `played` points: the first
    // server takes point 1, the other team points 2 and 3, and so on.
    private function tieBreakServer(played as Number) as Number {
        if (((played + 1) / 2) % 2 == 0) {
            return mTieBreakFirstServer;
        }
        return 1 - mTieBreakFirstServer;
    }
}
