import Toybox.Lang;
import Toybox.WatchUi;

// Asks "Unlink this watch?" before the main menu's Unlink forgets the
// token. Only a yes unlinks; no and back leave the watch linked.
class UnlinkConfirmationDelegate extends WatchUi.ConfirmationDelegate {

    private var _onUnlinked as Method or Null;

    // `onUnlinked` is called with no arguments after unlinking (the main
    // menu uses it to switch "Unlink" back to "Link watch").
    function initialize(onUnlinked as Method or Null) {
        ConfirmationDelegate.initialize();
        _onUnlinked = onUnlinked;
    }

    // Pushes the confirmation on top of the current screen.
    static function open(onUnlinked as Method or Null) as Void {
        var message = WatchUi.loadResource(Rez.Strings.UnlinkConfirm) as String;
        WatchUi.pushView(new WatchUi.Confirmation(message), new UnlinkConfirmationDelegate(onUnlinked),
            WatchUi.SLIDE_IMMEDIATE);
    }

    function onResponse(response as WatchUi.Confirm) as Boolean {
        if (response == WatchUi.CONFIRM_YES) {
            AccountUnlink.forget();
            var onUnlinked = _onUnlinked;
            if (onUnlinked != null) {
                onUnlinked.invoke();
            }
        }
        return true;
    }
}
