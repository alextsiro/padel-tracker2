import Toybox.Lang;

// Text and scroll helpers for the stats screens and the glance. Templates
// come from resources/strings (the views load them), so this module holds
// no WatchUi code and can be unit-tested.
(:glance)
module StatsFormat {

    // Longest name the server sends (WATCH_NAME_LENGTH in lib/stats.ts);
    // longer names end in an ellipsis after NAME_LENGTH - 1 characters.
    const NAME_LENGTH = 20;

    // How old the cached summary is. `templates` holds, in this order, the
    // texts for under a minute, minutes, hours and days; the last three take
    // the count as $1$. A negative age (the clock moved) counts as new.
    function ageText(seconds as Number, templates as Array<String>) as String {
        if (seconds < 60) {
            return templates[0];
        }
        if (seconds < 3600) {
            return Lang.format(templates[1], [seconds / 60]);
        }
        if (seconds < 86400) {
            return Lang.format(templates[2], [seconds / 3600]);
        }
        return Lang.format(templates[3], [seconds / 86400]);
    }

    // "#3" from the template "#$1$", or `none` while the player has no rank.
    function rankText(rank as Number or Null, template as String, none as String) as String {
        if (rank == null) {
            return none;
        }
        return Lang.format(template, [rank]);
    }

    // True when `shown` (a name from the API) is `username`, allowing for
    // the server shortening long names.
    function sameName(shown as String, username as String) as Boolean {
        if (shown.equals(username)) {
            return true;
        }
        if (username.length() <= NAME_LENGTH || shown.length() != NAME_LENGTH) {
            return false;
        }
        var keep = NAME_LENGTH - 1;
        return (shown.substring(0, keep) as String).equals(username.substring(0, keep) as String);
    }

    // The first row to show when scrolling a list of `count` rows of which
    // `visible` fit on the screen: between 0 and the last full page.
    function clampOffset(offset as Number, count as Number, visible as Number) as Number {
        var last = count - visible;
        if (offset > last) {
            offset = last;
        }
        if (offset < 0) {
            offset = 0;
        }
        return offset;
    }

    // The first row to show so that row `index` is on screen, roughly in the
    // middle; the top of the list when `index` is -1.
    function offsetShowing(index as Number, count as Number, visible as Number) as Number {
        if (index < 0) {
            return 0;
        }
        return clampOffset(index - (visible - 1) / 2, count, visible);
    }
}
