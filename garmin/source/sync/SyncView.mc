import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// The sync screen: sends the queued matches when shown and says how it
// went: "Saving...", "Saved", "Saved on watch, will sync", or the server's
// reason for refusing a match. SyncDelegate handles input.
class SyncView extends WatchUi.View {

    var sync as MatchSync;

    function initialize() {
        View.initialize();
        sync = new MatchSync(SyncScreens.client(null), method(:onChange));
    }

    function onShow() as Void {
        if (sync.state == SyncState.IDLE) {
            sync.start();
        }
    }

    function onChange() as Void {
        WatchUi.requestUpdate();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        var width = dc.getWidth();
        var height = dc.getHeight();
        var fitted = Graphics.fitTextToArea(message(), Graphics.FONT_SMALL, width * 3 / 4, height * 3 / 5, true);
        dc.drawText(width / 2, height / 2, Graphics.FONT_SMALL, fitted,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    private function message() as String {
        if (sync.state != SyncState.DONE) {
            return load(Rez.Strings.SyncSaving);
        }
        var outcome = sync.outcome();
        if (outcome == SyncState.OUTCOME_REFUSED) {
            var error = sync.lastError;
            if (error == null) {
                return load(Rez.Strings.SyncRefusedNoReason);
            }
            return Lang.format(load(Rez.Strings.SyncRefused), [error]);
        }
        if (outcome == SyncState.OUTCOME_UNLINKED) {
            return load(Rez.Strings.SyncUnlinked);
        }
        if (outcome == SyncState.OUTCOME_WAITING) {
            return load(Rez.Strings.SyncWaiting);
        }
        if (outcome == SyncState.OUTCOME_OTHER_ACCOUNT) {
            return load(Rez.Strings.SyncOtherAccount);
        }
        if (outcome == SyncState.OUTCOME_SAVED) {
            return load(Rez.Strings.SyncSaved);
        }
        return load(Rez.Strings.SyncNothing);
    }

    private function load(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }
}
