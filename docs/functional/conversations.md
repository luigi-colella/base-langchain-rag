# Conversations

 A Question and its Answer are stored together once the graph has answered, in one transaction, with the Answer's Citations (`conversations`, `messages`, `citations`; no LangGraph checkpointer). A Conversation is created when its first Question starts, titled with that Question's first line. The cited Documents are locked against deletion until the commit (`FOR KEY SHARE`); a Citation of a Document deleted meanwhile is stored as a deleted-document Citation (FM-28). A Question the graph could not answer is not stored: an exhausted AI quota is reported as "The AI service quota is exhausted, try again later" (FM-32). Questions are at most 2,000 characters (FM-53). Storing an Answer locks the Conversation (`FOR KEY SHARE`), so none is stored in a Conversation deleted meanwhile.

**Why:** Conversations are domain data (Citations, deleted-document markers) and belong in the application's own schema, not in a LangGraph checkpointer.

## Answer Status

Every Answer gets an Answer Status, computed from its `[n]` markers, which may be single (`[1]`), adjacent (`[1][3]`) or grouped (`[1, 3]`):

| Status | Condition |
|---|---|
| **Not found** | No Chunk passes the retrieval cutoff, or the model replies "Not found in your documents." (an Abstention). |
| **Supported** | At least one marker, and every marker numbers a Chunk retrieved for this Question. |
| **Unsupported** | Anything else: no marker, or a marker that numbers no retrieved Chunk. The Answer is shown with a warning. |

The UI also shows the model that wrote the Answer and invites the user to check the cited sources.

**Why:** the status describes this Answer, is deterministic and is tested exactly, and never presents an unsupported Answer as reliable; no recognised standard defines a numeric reliability threshold to calibrate against. Citations prove provenance, not entailment: a cited Chunk may still not support the sentence that cites it.

## Conversation deletion

* `DELETE /conversations/{id}` removes, in one transaction, the Conversation's messages, their Citations, its runs and their stored events. The `conversations` row stays as a tombstone: `deleted_at` is set and the title is cleared. An unknown id is a 404 `conversation_not_found`; a deleted one is a 404 `conversation_deleted`.
* A running answer is cancelled, not waited for: its task in the api process stops, and with it the model call; the run fails with "This conversation was deleted." (FM-61), then the deletion proceeds.
* Open event streams of the thread are closed by the server; the client's reconnection gets a 404 `conversation_deleted` and stops retrying (FM-64).
* Every route of a deleted thread answers 404 `conversation_deleted` and `run.start` is refused, so a stale tab cannot recreate it (FM-63). `GET /conversations/{id}` lets the chat page say the Conversation was deleted for old links.
* The chat page offers **Delete** with a confirmation dialog; afterwards it opens a new Conversation and drops the entry from the navigation.

**Why:** deleted Questions and Answers must not stay stored, while an old link or another tab must tell a deleted Conversation from a new one, whose id the browser chooses. Deleting never waits for an answer, and no client waits forever on a thread that no longer exists. One row per deleted Conversation is kept for good, and traces already sent to LangSmith stay there ([Tracing with LangSmith](../non-functional/observability.md#tracing-with-langsmith)).
