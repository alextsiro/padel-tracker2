import Toybox.Lang;
import Toybox.WatchUi;

// The first screen: one entry per feature. New match, Leaderboard and My
// stats are placeholders until their screens are built. The last entry is
// "Link watch" while the watch is not paired and "Unlink" once it is.
class MainMenu extends WatchUi.Menu2 {

    // Position of the Link watch / Unlink entry.
    private const ACCOUNT_INDEX = 3;

    function initialize() {
        Menu2.initialize({:title => Rez.Strings.MenuTitle});
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuNewMatch, null, :newMatch, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuLeaderboard, null, :leaderboard, null));
        addItem(new WatchUi.MenuItem(Rez.Strings.MenuMyStats, null, :myStats, null));
        addItem(accountItem());
    }

    // Shows "Link watch" or "Unlink" to match the stored token.
    function refresh() as Void {
        updateItem(accountItem(), ACCOUNT_INDEX);
    }

    private function accountItem() as WatchUi.MenuItem {
        var label = TokenStore.isPaired() ? Rez.Strings.MenuUnlink : Rez.Strings.MenuLinkWatch;
        return new WatchUi.MenuItem(label, null, :account, null);
    }
}
