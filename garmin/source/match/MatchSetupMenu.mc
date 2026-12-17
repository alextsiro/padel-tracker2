import Toybox.Lang;
import Toybox.WatchUi;

// The New match screen: Start, Players (on a linked watch, with how many
// are chosen, for example "2/3"), then the options, each showing its
// current value (deciding point, sets, first serve).
class MatchSetupMenu extends WatchUi.Menu2 {

    // Index of the first option: 2 with the Players entry, else 1.
    private var _first as Number;

    function initialize(setup as MatchSetup) {
        Menu2.initialize({:title => Rez.Strings.SetupTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.SetupStart, null, :start, null));
        _first = 1;
        var lineup = setup.lineup;
        if (lineup != null) {
            var count = Lang.format(WatchUi.loadResource(Rez.Strings.SetupPlayersCount) as String, [lineup.count()]);
            addItem(new WatchUi.MenuItem(Rez.Strings.LineupTitle, count, :players, null));
            _first = 2;
        }
        addItem(decidingPointItem(setup));
        addItem(setsItem(setup));
        addItem(firstServeItem(setup));
    }

    // Shows the current values of the options.
    function refresh(setup as MatchSetup) as Void {
        updateItem(decidingPointItem(setup), _first);
        updateItem(setsItem(setup), _first + 1);
        updateItem(firstServeItem(setup), _first + 2);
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
