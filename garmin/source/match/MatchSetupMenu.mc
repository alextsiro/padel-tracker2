import Toybox.Lang;
import Toybox.WatchUi;

// The New match screen: Start, then the options, each showing its current
// value (deciding point, sets, first serve).
class MatchSetupMenu extends WatchUi.Menu2 {

    function initialize(setup as MatchSetup) {
        Menu2.initialize({:title => Rez.Strings.SetupTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.SetupStart, null, :start, null));
        addItem(decidingPointItem(setup));
        addItem(setsItem(setup));
        addItem(firstServeItem(setup));
    }

    // Shows the current values of the options.
    function refresh(setup as MatchSetup) as Void {
        updateItem(decidingPointItem(setup), 1);
        updateItem(setsItem(setup), 2);
        updateItem(firstServeItem(setup), 3);
    }

    private function decidingPointItem(setup as MatchSetup) as WatchUi.MenuItem {
        var value = setup.goldenPoint ? Rez.Strings.SetupGolden : Rez.Strings.SetupAdvantage;
        return new WatchUi.MenuItem(Rez.Strings.SetupDecidingPoint, value, :decidingPoint, null);
    }

    private function setsItem(setup as MatchSetup) as WatchUi.MenuItem {
        var value = setup.bestOf == 1 ? Rez.Strings.SetupBestOf1 : Rez.Strings.SetupBestOf3;
        return new WatchUi.MenuItem(Rez.Strings.SetupSets, value, :sets, null);
    }

    private function firstServeItem(setup as MatchSetup) as WatchUi.MenuItem {
        var value = setup.firstServer == MatchTeam.US ? Rez.Strings.SetupUs : Rez.Strings.SetupThem;
        return new WatchUi.MenuItem(Rez.Strings.SetupFirstServe, value, :firstServe, null);
    }
}
