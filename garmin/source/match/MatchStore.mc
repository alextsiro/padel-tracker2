import Toybox.Application;
import Toybox.Lang;

// Keeps the match being played in Application.Storage, so it survives the
// app closing. Storage keys: "currentMatch" (PadelMatch.toDictionary()) and
// "currentMatchEnded" (true once the user ended it early).
class MatchStore {

    static function save(match as PadelMatch, ended as Boolean) as Void {
        Application.Storage.setValue("currentMatch", match.toDictionary() as Application.Storage.ValueType);
        Application.Storage.setValue("currentMatchEnded", ended);
    }

    // The stored match, or null when there is none or it cannot be read.
    static function load() as PadelMatch or Null {
        return PadelMatch.fromDictionary(Application.Storage.getValue("currentMatch"));
    }

    // True when a match is stored, without reading it.
    static function hasMatch() as Boolean {
        return Application.Storage.getValue("currentMatch") instanceof Dictionary;
    }

    // True when the stored match was ended early with "End match".
    static function isEnded() as Boolean {
        var ended = Application.Storage.getValue("currentMatchEnded");
        return ended instanceof Boolean && (ended as Boolean);
    }

    static function clear() as Void {
        Application.Storage.deleteValue("currentMatch");
        Application.Storage.deleteValue("currentMatchEnded");
    }
}
