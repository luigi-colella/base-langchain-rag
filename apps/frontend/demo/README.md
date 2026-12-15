# Demo video

A Playwright script that records the demo video of the project's README: it uploads a fictional company handbook (`documents/`), asks a Question, opens a citation and its passage, asks a follow-up and an out-of-scope Question, and deletes a cited Document. The overlay (`overlay.ts`) draws a mouse pointer and title cards above the app; they are not part of the app's UI. Captions are drawn by `render.ts` in a band below the app, so that they never hide it.

The script drives the real app against a stack that answers with Gemini, so the Answers differ from one recording to the next: watch every recording before using it. It is not a test and is not part of the quality gate or CI.

## Recording

1. Start the stack with a real `GOOGLE_API_KEY` (not `FAKE_AI_MODELS=true`) and an empty Library with no Conversations: the script checks both before it starts, and leaves its Documents and Conversation behind. Run it only against a stack whose data can be thrown away.
2. Record:

   ```bash
   npm --prefix apps/frontend run demo
   ```

   `DEMO_BASE_URL` points it at another address than http://localhost, and `DEMO_CHROMIUM` at a Chromium to use instead of the one Playwright installs. The recording (`video.webm`, 1280x640) and the times of its captions (`captions.json`) are written to `apps/frontend/test-results/demo/record.demo.ts-demo/`.
3. Render, with ffmpeg built with libx264 and fontconfig:

   ```bash
   cd apps/frontend && node demo/render.ts
   ```

   It writes `demo.mp4` (1280x720 H.264, the app above the caption band) and `demo.gif` (from the Question to its cited passage, 960 pixels wide) next to the recording. `DEMO_FONT` is a fontconfig pattern for the captions (default `sans-serif:bold`).
