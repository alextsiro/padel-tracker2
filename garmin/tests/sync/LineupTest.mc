import Toybox.Lang;
import Toybox.Test;

(:test)
function lineupIsCompleteWithThreePlayers(logger as Test.Logger) as Boolean {
    var lineup = new Lineup();
    Test.assert(!lineup.isComplete());
    lineup.choose(SyncKeys.PARTNER, new WatchPlayer(2, "Bea"));
    lineup.choose(SyncKeys.OPPONENT_1, new WatchPlayer(3, "Cy"));
    Test.assert(!lineup.isComplete());
    lineup.choose(SyncKeys.OPPONENT_2, new WatchPlayer(null, "Guest 1"));
    Test.assert(lineup.isComplete());
    return true;
}

(:test)
function lineupMovesAPlayerPickedTwice(logger as Test.Logger) as Boolean {
    var lineup = SyncFixtures.lineup();
    // Bea becomes an opponent: the partner position is empty again.
    lineup.choose(SyncKeys.OPPONENT_1, new WatchPlayer(2, "Bea"));
    Test.assert(lineup.get(SyncKeys.PARTNER) == null);
    Test.assertEqual((lineup.get(SyncKeys.OPPONENT_1) as WatchPlayer).id as Number, 2);
    Test.assert(!lineup.isComplete());
    return true;
}

(:test)
function lineupSurvivesStorage(logger as Test.Logger) as Boolean {
    var copy = Lineup.fromData(SyncFixtures.lineup().toData());
    Test.assert(copy.isComplete());
    Test.assertEqual((copy.get(SyncKeys.PARTNER) as WatchPlayer).id as Number, 2);
    Test.assert((copy.get(SyncKeys.OPPONENT_2) as WatchPlayer).isGuest());
    var partial = new Lineup();
    partial.choose(SyncKeys.OPPONENT_1, new WatchPlayer(3, "Cy"));
    var partialCopy = Lineup.fromData(partial.toData());
    Test.assert(partialCopy.get(SyncKeys.PARTNER) == null);
    Test.assert(partialCopy.get(SyncKeys.OPPONENT_1) != null);
    Test.assert(!Lineup.fromData("garbage").isComplete());
    return true;
}
