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

    // Once, on the first app start after the update that made matches
    // record their account (#167): binds every queued match that has no
    // account to the account still linked (TokenStore.username(), and the
    // user id when it is known), so matches queued by an older version go
    // to the account that was linked when they were saved rather than to
    // whichever account sends them first. When no account is linked they
    // stay unbound. Returns how many matches were bound.
    static function bindLegacyMatches() as Number {
        if (Application.Storage.getValue(SyncKeys.LEGACY_BOUND_KEY) != null) {
            return 0;
        }
        Application.Storage.setValue(SyncKeys.LEGACY_BOUND_KEY, true);
        return bindUnbound(TokenStore.userId(), TokenStore.username());
    }

    // Binds every queued match that has no account to `userId` / `username`
    // (QueuedMatch.bindTo() on matches with neither set). Nothing happens
    // without a username. Returns how many matches were bound.
    static function bindUnbound(userId as Number or Null, username as String or Null) as Number {
        if (username == null) {
            return 0;
        }
        var entries = all();
        var bound = 0;
        for (var i = 0; i < entries.size(); i++) {
            var entry = entries[i];
            if (entry.accountId == null && entry.accountName == null) {
                entry.bindTo(userId, username);
                bound += 1;
            }
        }
        if (bound > 0) {
            write(entries);
        }
        return bound;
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
