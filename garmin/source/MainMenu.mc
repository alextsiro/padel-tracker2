import Toybox.Lang;
import Toybox.WatchUi;

// The first screen: one entry per feature. The entries are placeholders
// until the feature screens are built.
class MainMenu extends WatchUi.Menu2 {

    function initialize() {
        Menu2.initialize({:title => Rez.Strings.MenuTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuNewMatch, null, :newMatch, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuLeaderboard, null, :leaderboard, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuMyStats, null, :myStats, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuLinkWatch, null, :linkWatch, null));
    }
}
