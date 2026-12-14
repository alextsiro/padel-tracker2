import Toybox.Lang;
import Toybox.Test;

(:test)
function statsFormatAgeTextPicksTheUnit(logger as Test.Logger) as Boolean {
    var templates = ["now", "$1$m", "$1$h", "$1$d"] as Array<String>;
    Test.assert("now".equals(StatsFormat.ageText(0, templates)));
    Test.assert("now".equals(StatsFormat.ageText(59, templates)));
    Test.assert("1m".equals(StatsFormat.ageText(60, templates)));
    Test.assert("59m".equals(StatsFormat.ageText(3599, templates)));
    Test.assert("1h".equals(StatsFormat.ageText(3600, templates)));
    Test.assert("23h".equals(StatsFormat.ageText(86399, templates)));
    Test.assert("2d".equals(StatsFormat.ageText(2 * 86400 + 5, templates)));
    return true;
}

(:test)
function statsFormatAgeTextTreatsANegativeAgeAsNew(logger as Test.Logger) as Boolean {
    var templates = ["now", "$1$m", "$1$h", "$1$d"] as Array<String>;
    Test.assert("now".equals(StatsFormat.ageText(-300, templates)));
    return true;
}

(:test)
function statsFormatRankText(logger as Test.Logger) as Boolean {
    Test.assert("#3".equals(StatsFormat.rankText(3, "#$1$", "No rank")));
    Test.assert("No rank".equals(StatsFormat.rankText(null, "#$1$", "No rank")));
    return true;
}

(:test)
function statsFormatSameNameAllowsForShortenedNames(logger as Test.Logger) as Boolean {
    Test.assert(StatsFormat.sameName("ana", "ana"));
    Test.assert(!StatsFormat.sameName("ana", "Ana"));
    Test.assert(!StatsFormat.sameName("anabel", "ana"));
    // The server keeps 19 characters of a longer name and adds an ellipsis.
    Test.assert(StatsFormat.sameName("Bernadette Alexandr…", "Bernadette Alexandra Smith"));
    Test.assert(!StatsFormat.sameName("Bernadette Alexandx…", "Bernadette Alexandra Smith"));
    // A name of exactly 20 characters is sent unchanged.
    Test.assert(!StatsFormat.sameName("Bernadette Alexandr…", "Bernadette Alexandra"));
    return true;
}

(:test)
function statsFormatClampOffsetStaysInTheList(logger as Test.Logger) as Boolean {
    Test.assertEqual(StatsFormat.clampOffset(0, 10, 4), 0);
    Test.assertEqual(StatsFormat.clampOffset(3, 10, 4), 3);
    Test.assertEqual(StatsFormat.clampOffset(9, 10, 4), 6);
    Test.assertEqual(StatsFormat.clampOffset(-1, 10, 4), 0);
    // Fewer rows than fit: never scrolls.
    Test.assertEqual(StatsFormat.clampOffset(2, 3, 4), 0);
    // An empty list.
    Test.assertEqual(StatsFormat.clampOffset(1, 0, 4), 0);
    return true;
}

(:test)
function statsFormatOffsetShowingCentresTheRow(logger as Test.Logger) as Boolean {
    Test.assertEqual(StatsFormat.offsetShowing(-1, 10, 4), 0);
    Test.assertEqual(StatsFormat.offsetShowing(0, 10, 4), 0);
    Test.assertEqual(StatsFormat.offsetShowing(5, 10, 4), 4);
    Test.assertEqual(StatsFormat.offsetShowing(9, 10, 4), 6);
    Test.assertEqual(StatsFormat.offsetShowing(2, 3, 5), 0);
    return true;
}
