import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;

// Makes the idempotency key of a match (the Idempotency-Key header of
// POST /api/matches, 1 to 64 characters). It is generated once when the
// match starts and stored with it, so every retry of the same match sends
// the same key and the server records the match only once.
class MatchKey {

    // "w" and 32 hex digits: the time, the uptime and two random numbers.
    static function generate() as String {
        var now = Time.now().value();
        var timer = System.getTimer();
        // Mixing in the generator's own next value keeps two keys made in
        // the same millisecond apart.
        Math.srand(now ^ timer ^ Math.rand());
        return "w" + hex(now) + hex(timer) + hex(Math.rand()) + hex(Math.rand());
    }

    // True when `key` can be sent: 1 to 64 characters.
    static function isValid(key as Object or Null) as Boolean {
        return key instanceof String && (key as String).length() > 0 && (key as String).length() <= 64;
    }

    private static function hex(value as Number) as String {
        return value.format("%08x");
    }
}
