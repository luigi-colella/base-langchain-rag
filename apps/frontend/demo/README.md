# Demo video

A Playwright script that records the demo video of the project's README: it uploads a fictional company handbook (`documents/`), asks Questions, opens a citation, asks a follow-up and an out-of-scope Question, and deletes a cited Document. The overlay (`overlay.ts`) draws a mouse pointer, captions and title cards above the app; they are not part of the app's UI.

The script drives the real app against a stack that answers with Gemini, so the Answers differ from one recording to the next: watch every recording before using it. It is not a test and is not part of the quality gate or CI.

## Recording

1. Start the stack with a real `GOOGLE_API_KEY` (not `FAKE_AI_MODELS=true`) and an empty Library with no Conversations: the script checks both before it starts.
2. Record:

   ```bash
   npm --prefix apps/frontend run demo
   ```

   `DEMO_BASE_URL` points it at another address than http://localhost.
3. The video is written to `apps/frontend/test-results/demo/`, with `segments.json`: the stretches spent waiting for indexing, which can be played back faster when editing.

The script uploads and deletes Documents and creates a Conversation: run it only against a stack whose data can be thrown away.
