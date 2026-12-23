# Creative Agent — GoStudio.ai Product Engineering Assignment

An AI creative agent chat app: describe what you want, watch the agent work,
get an image or video back in the thread. Built on the **fal Agent SDK**
(`@fal-ai/client@1.11.0-alpha.4`, `agent.stream()`).

**By:** Gautham Krishna S · Portfolio: https://gaaautams.github.io · GitHub: https://github.com/gaaautams

## Live demo

**https://gaaautams.github.io/gostudio-creative-agent/**

GitHub Pages is static hosting (no Node server), so the live page runs in
**clearly-labelled client-side demo mode**: if `/api/generate` is unreachable,
the browser itself generates a demo image (Pollinations) or returns a sample
video, and the thread says it is a demo result, not fal. Keys pasted in the
sidebar are still stored only in localStorage. For real fal Agent SDK
generation (primary path), run the server locally below — the server path is
always tried first when present.

## Run it

```bash
npm install
npm start          # http://localhost:3000
```

No key needed to try it — without one it runs in **demo mode** (full UX,
sample results). For real generation, either:

- set `FAL_KEY=your_key npm start` (key with the **AGENT** permission preset), or
- paste your key in the sidebar — it is stored only in your browser's
  localStorage and sent per-request to your own local server, never committed.

### Free testing fallback: NVIDIA NIM

The brief requires the **fal Agent SDK**, and fal is the primary provider
(image + video + editing, agentic). But fal needs paid credit to generate.
So for free end-to-end testing I added a fallback: **NVIDIA NIM
FLUX.2-klein-4b**, which has a free developer tier.

- Get a free key (`nvapi-…`) at https://build.nvidia.com (FLUX.2-klein-4b
  model page → Get API Key).
- Run with `NVIDIA_API_KEY=nvapi-... npm start`, or paste it in the sidebar's
  NVIDIA field (localStorage only, same as the fal key).
- Provider order in `server.mjs`: **fal → NVIDIA → demo**. If fal errors
  (e.g. empty balance) and an NVIDIA key is present, image requests retry on
  NVIDIA automatically and the thread says so.
- NVIDIA path is image-only (no video/editing) and calls
  `POST https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b`
  with `cfg_scale:1`, `steps:4` (the older FLUX.1-schnell/dev endpoints
  reached end-of-life on 2026-12-06 and now return HTTP 410 — verified live;
  klein-4b is the current free lane); the JPEG comes back as
  `artifacts[0].base64` and is rendered as a data URL. Override the model
  with `NVIDIA_MODEL`. Free tier is rate-limited — fine for testing, not a
  production plan, and it does not replace fal for the actual assignment.

Node 22.22+ recommended (SDK requirement).

## V1 — what I shipped, and why

The brief says scope for 1–2 days and judge the decisions. I prioritised the
core loop a real user feels: **prompt → visible progress → media in thread →
come back later**.

1. **Chat thread with streaming progress** — `agent.stream()` yields complete
   snapshots; the UI replaces state per snapshot (per SDK docs), so users see
   status/text/media appear live instead of a spinner.
2. **Image + video results with download** — artifacts' files are rendered by
   `media_type`; every result has a download link.
3. **Attach / edit** — attach a photo *or video* file (preview before send,
   "Edit mode" label) or paste an image/video URL in the prompt. Images go to
   the agent as `input_image`, videos as `input_file` (`file_url` — the SDK's
   supported parts are `input_text`/`input_image`/`input_file`), and the
   prompt is framed as an edit instruction for the attached source.
3b. **Agentic clarifying questions** — a vague goal ("make a poster",
   "something cool") gets clarifying questions (subject? image or video?
   style?) before any generation is spent; the reply is merged into the
   prompt, or "just generate" skips ahead. Server-side `pending_inputs`
   questions from fal are also shown in-thread.
4. **Style presets** — one-tap Photorealistic / Cinematic / Anime / Product
   shot / 3D render / Watercolor, appended to the prompt. Cheapest way to help
   non-expert users get good results without a settings maze.
5. **Conversation history** — chats persist in localStorage and can be
   reopened from the sidebar; new-chat button included.
6. **Demo mode + NVIDIA fallback** — no key = still fully usable with sample
   results; a free NVIDIA NIM key gives real FLUX images without fal credit,
   so a reviewer can evaluate the product thinking without spending.
7. **Key safety** — the fal key never ships in frontend code. The browser
   talks only to my Node server; the server calls fal. (Sidebar key is the
   reviewer's own, kept in their localStorage.)

Deliberately cut from V1: accounts/auth, payments, multi-user, fancy editor.
None of those prove the core creative loop.

## V2 — next, in priority order

1. **Answer agent questions/approvals in-thread** — `pending_inputs` are shown
   today; wiring `responses.answer()` makes it truly agentic (clarify before
   spending credits). *Why: prevents wasted generations.*
2. **Server-side conversations** — use SDK `conversations` instead of
   localStorage so history follows the user across devices. *Why: retention.*
3. **Variations / upscale / animate-this-image buttons** on each result.
   *Why: iteration is where creative tools win.*
4. **Cost preview + approval before expensive video jobs** (usage/cost fields
   are already in the response). *Why: trust.*
5. **Gallery view + share links** for generations. *Why: creators share.*
6. **Auth + per-user credits** before any public launch. *Why: abuse/cost.*

## How the code works (for the review call)

- `server.mjs` — zero-framework Node server. Serves `public/`, and
  `POST /api/generate` streams Server-Sent Events to the browser.
  - With a key: `createFalClient({ credentials }).agent.stream({ input })`
    where input is `[{ role:"user", content:[input_text, input_image?] }]`.
  - Each SDK snapshot is normalised (`output_text`, `artifacts[].files[]`,
    `pending_inputs`, `error`) into a small JSON shape, so the frontend
    doesn't depend on alpha SDK internals.
  - Without a fal key: `nvidiaStream()` (free NIM FLUX.2-klein-4b, image only)
    or `demoStream()` emit the same snapshot shape — the UI cannot tell the
    difference, which kept demo/live honest. fal errors also fall through
    to NVIDIA when a key is available.
- `public/index.html` — single-file UI (no build step = nothing to break in
  review). Reads the SSE stream, replaces the live agent bubble per snapshot,
  renders image/video + download, saves chats to localStorage. Also holds the
  clarifying-question flow, photo/video attach + edit mode, and the static
  client-side demo fallback used on GitHub Pages.
- `package.json` — one dependency: `@fal-ai/client` pinned to the alpha
  version from the fal Agent SDK docs.

## Trade-offs I made

- **No Vite/React**: one HTML file + one server file is explainable line by
  line and runs anywhere; framework would add review friction, not user value,
  at this scope.
- **localStorage history over DB**: correct for a 1–2 day prototype; V2 moves
  to SDK conversations.
- **SSE over WebSockets**: one-way progress is all we need; SSE is simpler
  and auto-reconnects.
