import Toybox.Lang;

// Forgets the linked account on this watch. Holds no WatchUi code so it can
// be unit-tested; UnlinkConfirmationDelegate calls it once the user agrees.
// The device stays listed on the server until it is revoked there.
module AccountUnlink {

    // Clears the device token and the cached stats summary of the account.
    function forget() as Void {
        TokenStore.clear();
        SummaryCache.clear();
    }
}
