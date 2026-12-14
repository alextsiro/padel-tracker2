import Toybox.Attention;
import Toybox.Lang;
import Toybox.System;

// Vibrates for a MatchEvent: short for a point, longer for a game, set or
// match. Does nothing when the watch cannot vibrate or vibration is off.
module MatchFeedback {

    function vibrate(event as Number) as Void {
        if (event == MatchEvent.NONE || !(Attention has :vibrate) || !System.getDeviceSettings().vibrateOn) {
            return;
        }
        var profile = event == MatchEvent.POINT
            ? new Attention.VibeProfile(50, 80)
            : new Attention.VibeProfile(100, 450);
        Attention.vibrate([profile] as Array<Attention.VibeProfile>);
    }
}
