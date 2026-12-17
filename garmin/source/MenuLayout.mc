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

    // Where the focus goes when Live match appears or goes away, so the
    // entry that had it keeps it: `focus` is its position before, `hadLive`
    // and `hasLive` tell whether Live match was shown before and after. When
    // Live match itself had the focus and goes away, the new first entry
    // gets it. A negative `focus` (unknown) counts as the first entry.
    function moveFocus(focus as Number, hadLive as Boolean, hasLive as Boolean) as Number {
        var index = focus < 0 ? 0 : focus;
        if (hadLive == hasLive) {
            return index;
        }
        if (hasLive) {
            return index + 1;
        }
        return index > 0 ? index - 1 : 0;
    }

    // `focus` kept on an entry of a menu with Live match (`hasLive`) and
    // Sync (n) (`hasSync`) shown or not: at least the first entry and at
    // most the last one, for example after Sync (n), which had the focus,
    // went away.
    function clampFocus(focus as Number, hasLive as Boolean, hasSync as Boolean) as Number {
        var last = size(hasLive, hasSync) - 1;
        if (focus > last) {
            return last;
        }
        return focus < 0 ? 0 : focus;
    }

    // How many entries the menu has.
    function size(hasLive as Boolean, hasSync as Boolean) as Number {
        return syncIndex(hasLive) + (hasSync ? 1 : 0);
    }
}
