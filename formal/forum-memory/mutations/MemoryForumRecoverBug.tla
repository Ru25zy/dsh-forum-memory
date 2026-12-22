---------------------------- MODULE MemoryForumRecoverBug ----------------------------
(*
  Bounded TLA+ model of the forum-memory storage protocol.

  Scope:
  - One serialized MemoryStore writer serves all workspaces.
  - Markdown is the source of truth. The SQLite index is derived.
  - A write uses an intent journal, an atomic file change, then an index commit.
  - A crash may happen at any state. Recovery rebuilds the index from the active
    Markdown files and clears the pending intent.
  - Archive and restore are modeled as atomic file-state transitions. Archive
    removes the active record; restore moves the archived record back to active.
  - Post bodies are abstracted away; a post record tracks only provenance and
    timestamps. Every Update is assumed to be a real content change.

  Model checking is bounded by MaxOps operation intents. Start with 1 workspace
  and 2 post ids; the module is parameterized over workspaces.

  All optional values use the same record shape so TLC's first-order type
  checker never compares unrelated value types.
*)
EXTENDS Naturals, FiniteSets

CONSTANTS Workspaces, PostIds, Models, MaxOps

DefaultWorkspace == CHOOSE w \in Workspaces : TRUE
DefaultPostId == CHOOSE id \in PostIds : TRUE
DefaultModel == CHOOSE m \in Models : TRUE

PostValue ==
  [present : BOOLEAN, author : Models, createdAt : Nat, updatedAt : Nat, lastEditedBy : Models]

OriginValue == [present : BOOLEAN, author : Models, createdAt : Nat]

JournalValue ==
  [pending : BOOLEAN, op : {"none", "create", "update", "archive", "restore"},
   w : Workspaces, id : PostIds, model : Models, time : Nat]

Absent ==
  [present |-> FALSE, author |-> DefaultModel, createdAt |-> 0,
   updatedAt |-> 0, lastEditedBy |-> DefaultModel]

NoOrigin == [present |-> FALSE, author |-> DefaultModel, createdAt |-> 0]

NoJournal ==
  [pending |-> FALSE, op |-> "none", w |-> DefaultWorkspace,
   id |-> DefaultPostId, model |-> DefaultModel, time |-> 0]

VARIABLES
  active,      \* workspace -> post id -> persisted Markdown record
  archived,    \* workspace -> post id -> archived Markdown record
  index,       \* derived SQLite view: workspace -> post id -> indexed record
  journal,     \* durable intent for the one in-flight write
  crashed,
  clock,       \* next operation timestamp; also bounds the number of Begin steps
  origin       \* ghost state: immutable {author, createdAt} assigned on creation

vars == <<active, archived, index, journal, crashed, clock, origin>>

EmptyPosts == [w \in Workspaces |-> [id \in PostIds |-> Absent]]
EmptyOrigins == [w \in Workspaces |-> [id \in PostIds |-> NoOrigin]]

Init ==
  /\ active = EmptyPosts
  /\ archived = EmptyPosts
  /\ index = EmptyPosts
  /\ journal = NoJournal
  /\ crashed = FALSE
  /\ clock = 0
  /\ origin = EmptyOrigins

CanBegin ==
  /\ ~crashed
  /\ ~journal.pending
  /\ clock < MaxOps

\* ------------------------- begin an intent (no file/index change) ----------

BeginCreate(w, id, m) ==
  /\ CanBegin
  /\ ~active[w][id].present
  /\ ~archived[w][id].present
  /\ journal' = [pending |-> TRUE, op |-> "create", w |-> w, id |-> id, model |-> m, time |-> clock]
  /\ clock' = clock + 1
  /\ UNCHANGED <<active, archived, index, crashed, origin>>

BeginUpdate(w, id, m) ==
  /\ CanBegin
  /\ active[w][id].present
  /\ index[w][id].present
  /\ journal' = [pending |-> TRUE, op |-> "update", w |-> w, id |-> id, model |-> m, time |-> clock]
  /\ clock' = clock + 1
  /\ UNCHANGED <<active, archived, index, crashed, origin>>

BeginArchive(w, id, m) ==
  /\ CanBegin
  /\ active[w][id].present
  /\ index[w][id].present
  /\ journal' = [pending |-> TRUE, op |-> "archive", w |-> w, id |-> id, model |-> m, time |-> clock]
  /\ clock' = clock + 1
  /\ UNCHANGED <<active, archived, index, crashed, origin>>

BeginRestore(w, id, m) ==
  /\ CanBegin
  /\ archived[w][id].present
  /\ ~active[w][id].present
  /\ ~index[w][id].present
  /\ journal' = [pending |-> TRUE, op |-> "restore", w |-> w, id |-> id, model |-> m, time |-> clock]
  /\ clock' = clock + 1
  /\ UNCHANGED <<active, archived, index, crashed, origin>>

\* ------------------------- atomic Markdown file change ---------------------

FileWrite ==
  /\ ~crashed
  /\ journal.pending
  /\ LET j == journal IN
       \/ /\ j.op = "create"
          /\ ~active[j.w][j.id].present
          /\ active' = [active EXCEPT ![j.w][j.id] =
                [present |-> TRUE, author |-> j.model, createdAt |-> j.time,
                 updatedAt |-> j.time, lastEditedBy |-> j.model]]
          /\ origin' = [origin EXCEPT ![j.w][j.id] =
                [present |-> TRUE, author |-> j.model, createdAt |-> j.time]]
          /\ UNCHANGED <<archived, index, journal, crashed, clock>>
       \/ /\ j.op = "update"
          /\ active[j.w][j.id].present
          /\ active[j.w][j.id].updatedAt < j.time
          /\ active' = [active EXCEPT ![j.w][j.id] =
                [present |-> TRUE,
                 author |-> active[j.w][j.id].author,
                 createdAt |-> active[j.w][j.id].createdAt,
                 updatedAt |-> j.time,
                 lastEditedBy |-> j.model]]
          /\ UNCHANGED <<archived, index, journal, crashed, clock, origin>>
       \/ /\ j.op = "archive"
          /\ active[j.w][j.id].present
          /\ ~archived[j.w][j.id].present
          /\ active' = [active EXCEPT ![j.w][j.id] = Absent]
          /\ archived' = [archived EXCEPT ![j.w][j.id] = active[j.w][j.id]]
          /\ UNCHANGED <<index, journal, crashed, clock, origin>>
       \/ /\ j.op = "restore"
          /\ archived[j.w][j.id].present
          /\ ~active[j.w][j.id].present
          /\ active' = [active EXCEPT ![j.w][j.id] = archived[j.w][j.id]]
          /\ archived' = [archived EXCEPT ![j.w][j.id] = Absent]
          /\ UNCHANGED <<index, journal, crashed, clock, origin>>

\* ------------------------- commit the derived index -------------------------

Commit ==
  /\ ~crashed
  /\ journal.pending
  /\ active[journal.w][journal.id] # index[journal.w][journal.id]
  /\ index' = [index EXCEPT ![journal.w][journal.id] = active[journal.w][journal.id]]
  /\ journal' = NoJournal
  /\ UNCHANGED <<active, archived, crashed, clock, origin>>

\* ------------------------- crash and recovery -------------------------------

Crash ==
  /\ ~crashed
  /\ crashed' = TRUE
  /\ UNCHANGED <<active, archived, index, journal, clock, origin>>

\* Files are authoritative: rebuild the derived index from the active files and
\* clear the intent. If FileWrite did not happen, this leaves the old state; if
\* it did, this rolls the derived index forward to the file state.
Recover ==
  /\ crashed
  /\ index' = index
  /\ journal' = NoJournal
  /\ crashed' = FALSE
  /\ UNCHANGED <<active, archived, clock, origin>>

Next ==
  \/ \E w \in Workspaces, id \in PostIds, m \in Models : BeginCreate(w, id, m)
  \/ \E w \in Workspaces, id \in PostIds, m \in Models : BeginUpdate(w, id, m)
  \/ \E w \in Workspaces, id \in PostIds, m \in Models : BeginArchive(w, id, m)
  \/ \E w \in Workspaces, id \in PostIds, m \in Models : BeginRestore(w, id, m)
  \/ FileWrite
  \/ Commit
  \/ Crash
  \/ Recover

Spec == Init /\ [][Next]_vars

\* ------------------------------- invariants ---------------------------------

TypeOK ==
  /\ active \in [Workspaces -> [PostIds -> PostValue]]
  /\ archived \in [Workspaces -> [PostIds -> PostValue]]
  /\ index \in [Workspaces -> [PostIds -> PostValue]]
  /\ journal \in JournalValue
  /\ crashed \in BOOLEAN
  /\ clock \in 0..MaxOps
  /\ origin \in [Workspaces -> [PostIds -> OriginValue]]

AbsentNormalized ==
  \A w \in Workspaces, id \in PostIds :
    /\ (~active[w][id].present => active[w][id] = Absent)
    /\ (~archived[w][id].present => archived[w][id] = Absent)
    /\ (~index[w][id].present => index[w][id] = Absent)
    /\ (~origin[w][id].present => origin[w][id] = NoOrigin)

\* At every idle, non-crashed state the derived index equals the file state.
\* Intermediate states with a pending journal may temporarily differ.
QuiescentConsistent ==
  (~crashed /\ ~journal.pending) => index = active

\* Archived and active are mutually exclusive for the same UUID. Restore moves
\* the same post back to active; BeginCreate's guard forbids creating a new post
\* with a UUID that is still in the archive.
ArchiveInactive ==
  \A w \in Workspaces, id \in PostIds :
    archived[w][id].present => ~active[w][id].present

\* Author and creation time are immutable after creation. The ghost origin map
\* records the values assigned when the create was first written.
MetadataStable ==
  \A w \in Workspaces, id \in PostIds :
    /\ (active[w][id].present =>
          /\ active[w][id].author = origin[w][id].author
          /\ active[w][id].createdAt = origin[w][id].createdAt)
    /\ (archived[w][id].present =>
          /\ archived[w][id].author = origin[w][id].author
          /\ archived[w][id].createdAt = origin[w][id].createdAt)

TimestampsOrdered ==
  \A w \in Workspaces, id \in PostIds :
    /\ (active[w][id].present => active[w][id].createdAt <= active[w][id].updatedAt)
    /\ (archived[w][id].present => archived[w][id].createdAt <= archived[w][id].updatedAt)

\* Any stored post (active or archived) has a recorded origin.
OriginPresent ==
  \A w \in Workspaces, id \in PostIds :
    (active[w][id].present \/ archived[w][id].present) => origin[w][id].present

=============================================================================
