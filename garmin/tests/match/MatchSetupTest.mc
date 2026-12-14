import Toybox.Lang;
import Toybox.Test;

(:test)
function matchSetupDefaults(logger as Test.Logger) as Boolean {
    var setup = new MatchSetup();
    var match = setup.newMatch();
    Test.assert(match.isGoldenPoint());
    Test.assertEqual(match.bestOf(), 3);
    Test.assertEqual(match.server(), MatchTeam.US);
    return true;
}

(:test)
function matchSetupTogglesEveryOption(logger as Test.Logger) as Boolean {
    var setup = new MatchSetup();
    setup.toggleDecidingPoint();
    setup.toggleSets();
    setup.toggleFirstServer();
    var match = setup.newMatch();
    Test.assert(!match.isGoldenPoint());
    Test.assertEqual(match.bestOf(), 1);
    Test.assertEqual(match.server(), MatchTeam.THEM);

    setup.toggleDecidingPoint();
    setup.toggleSets();
    setup.toggleFirstServer();
    Test.assert(setup.goldenPoint);
    Test.assertEqual(setup.bestOf, 3);
    Test.assertEqual(setup.firstServer, MatchTeam.US);
    return true;
}
