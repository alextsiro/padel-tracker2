import Toybox.Lang;

// The options chosen on the New match screen. Defaults: golden point, best
// of 3, "Us" serving first. On a linked watch the players are chosen there
// too (#191): `lineup` holds them, and Start opens Players until all three
// are chosen. Unlinked, `lineup` is null and the players are chosen at Save.
class MatchSetup {

    var goldenPoint as Boolean;
    var bestOf as Number;
    var firstServer as Number;
    var lineup as Lineup or Null;
    // The account linked when the setup opened; its player list is offered.
    private var _account as String or Null;

    function initialize() {
        goldenPoint = true;
        bestOf = 3;
        firstServer = MatchTeam.US;
        _account = TokenStore.username();
        lineup = TokenStore.isPaired() ? new Lineup() : null;
    }

    // The players to keep with the match at Start: the chosen ones, or null
    // when none are chosen or the account linked when the setup opened is no
    // longer linked (a 401 while choosing forgets it).
    function chosenLineup() as Lineup or Null {
        var players = lineup;
        var account = _account;
        if (players == null || players.count() == 0 || account == null
                || !account.equals(TokenStore.username())) {
            return null;
        }
        return players;
    }

    // True when Start may begin the match: the watch is not linked, or all
    // three players are chosen. Otherwise Start opens Players.
    function canStart() as Boolean {
        var players = lineup;
        return players == null || players.isComplete();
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
