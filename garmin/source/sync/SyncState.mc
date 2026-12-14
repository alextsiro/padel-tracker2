import Toybox.Lang;

// The state of a MatchSync run and what it achieved.
module SyncState {

    const IDLE = 0;
    const SENDING = 1;
    const DONE = 2;

    // Outcomes of a finished run, most important first.
    // The server refused a match (a 4xx): it is kept under Sync.
    const OUTCOME_REFUSED = 0;
    // A match could not be sent (no connection, server error, no server):
    // it stays on the watch and is sent later.
    const OUTCOME_WAITING = 1;
    // As OUTCOME_WAITING, because the watch is not linked.
    const OUTCOME_UNLINKED = 2;
    // Every match that was waiting has been saved.
    const OUTCOME_SAVED = 3;
    // Nothing was waiting.
    const OUTCOME_NOTHING = 4;
    // Nothing failed, but matches of another account were not sent: they
    // wait under Sync to be discarded. Ranked after OUTCOME_WAITING and
    // before OUTCOME_SAVED.
    const OUTCOME_OTHER_ACCOUNT = 5;
}
