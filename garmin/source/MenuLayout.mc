import Toybox.Lang;

// Positions of the main menu's entries (MainMenu). Live match (#193), when
// shown, is the first entry and moves every other entry down by one; the
// fixed entries are New match, Leaderboard, My stats and Link watch /
// Unlink, and Sync (n) follows them while matches wait. Holds no WatchUi
// code.
module MenuLayout {

    // Position of the Live match entry while it is shown.
    const LIVE_INDEX = 0;
    // Positions of Link watch / Unlink and of Sync (n) without Live match.
    const ACCOUNT_INDEX = 3;
    const SYNC_INDEX = 4;

    // How far the other entries move down: 1 while Live match is shown.
    function offset(hasLive as Boolean) as Number {
        return hasLive ? 1 : 0;
    }

    // Position of Link watch / Unlink.
    function accountIndex(hasLive as Boolean) as Number {
        return ACCOUNT_INDEX + offset(hasLive);
    }

    // Position of Sync (n).
    function syncIndex(hasLive as Boolean) as Number {
        return SYNC_INDEX + offset(hasLive);
    }

    // How many entries the menu has.
    function size(hasLive as Boolean, hasSync as Boolean) as Number {
        return syncIndex(hasLive) + (hasSync ? 1 : 0);
    }
}
