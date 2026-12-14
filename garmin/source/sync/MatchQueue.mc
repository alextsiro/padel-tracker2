import Toybox.Application;
import Toybox.Lang;

// The finished matches waiting to be sent, oldest first, in
// Application.Storage (key SyncKeys.QUEUE_KEY), so they survive the app
// closing and are sent once the phone is in range. A match stays until the
// server saved it or the user discards it.
class MatchQueue {

    static function all() as Array<QueuedMatch> {
        var entries = [] as Array<QueuedMatch>;
        var stored = Application.Storage.getValue(SyncKeys.QUEUE_KEY);
        if (!(stored instanceof Array)) {
            return entries;
        }
        var list = stored as Array;
        for (var i = 0; i < list.size(); i++) {
            var entry = QueuedMatch.fromData(list[i] as Object or Null);
            if (entry != null) {
                entries.add(entry);
            }
        }
        return entries;
    }

    // How many matches are kept, refused ones included ("Sync (n)").
    static function count() as Number {
        return all().size();
    }

    // The keys of the matches waiting to be sent (not refused), oldest
    // first.
    static function pendingKeys() as Array<String> {
        var entries = all();
        var keys = [] as Array<String>;
        for (var i = 0; i < entries.size(); i++) {
            if (!entries[i].isRefused()) {
                keys.add(entries[i].key);
            }
        }
        return keys;
    }

    static function find(key as String) as QueuedMatch or Null {
        var entries = all();
        var index = indexOf(entries, key);
        return index < 0 ? null : entries[index];
    }

    // Adds `entry`, or replaces the match with the same key (so a match is
    // never queued twice). Returns false, changing nothing, when `entry` is
    // new and the queue already holds SyncKeys.MAX_QUEUE matches.
    static function put(entry as QueuedMatch) as Boolean {
        var entries = all();
        var index = indexOf(entries, entry.key);
        if (index < 0) {
            if (entries.size() >= SyncKeys.MAX_QUEUE) {
                return false;
            }
            entries.add(entry);
        } else {
            entries[index] = entry;
        }
        write(entries);
        return true;
    }

    // Removes the match with `key`, if it is there.
    static function remove(key as String) as Void {
        var entries = all();
        var index = indexOf(entries, key);
        if (index >= 0) {
            entries.remove(entries[index]);
            write(entries);
        }
    }

    // Marks the match with `key` as refused by the server.
    static function refuse(key as String, message as String or Null) as Void {
        var entry = find(key);
        if (entry != null) {
            entry.refuse(message);
            put(entry);
        }
    }

    private static function indexOf(entries as Array<QueuedMatch>, key as String) as Number {
        for (var i = 0; i < entries.size(); i++) {
            if (entries[i].key.equals(key)) {
                return i;
            }
        }
        return -1;
    }

    private static function write(entries as Array<QueuedMatch>) as Void {
        if (entries.size() == 0) {
            Application.Storage.deleteValue(SyncKeys.QUEUE_KEY);
            return;
        }
        var data = [] as Array<Dictionary>;
        for (var i = 0; i < entries.size(); i++) {
            data.add(entries[i].toData());
        }
        Application.Storage.setValue(SyncKeys.QUEUE_KEY, data as Application.Storage.ValueType);
    }
}
