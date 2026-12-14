import Toybox.Lang;

// Forgets the linked account on this watch. Holds no WatchUi code so it can
// be unit-tested; UnlinkConfirmationDelegate calls it once the user agrees.
// The device stays listed on the server until it is revoked there.
module AccountUnlink {

    // Forgets the account through Session.forget(): the device token, the
    // username and user id, the cached stats summary and the cached player
    // list. Matches waiting to be sent are kept.
    function forget() as Void {
        Session.forget();
    }
}
