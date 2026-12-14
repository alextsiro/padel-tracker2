import Toybox.Lang;

// The options chosen on the New match screen. Defaults: golden point, best
// of 3, "Us" serving first.
class MatchSetup {

    var goldenPoint as Boolean;
    var bestOf as Number;
    var firstServer as Number;

    function initialize() {
        goldenPoint = true;
        bestOf = 3;
        firstServer = MatchTeam.US;
    }

    // Golden point <-> advantage.
    function toggleDecidingPoint() as Void {
        goldenPoint = !goldenPoint;
    }

    // Best of 3 <-> best of 1.
    function toggleSets() as Void {
        bestOf = bestOf == 3 ? 1 : 3;
    }

    // Us <-> Them.
    function toggleFirstServer() as Void {
        firstServer = 1 - firstServer;
    }

    function newMatch() as PadelMatch {
        return new PadelMatch(bestOf, goldenPoint, firstServer);
    }
}
