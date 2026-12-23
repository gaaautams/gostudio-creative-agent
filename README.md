# Creative Agent — GoStudio.ai Product Engineering Assignment

An AI creative agent chat app: describe what you want, watch the agent work,
get an image or video back in the thread. Built on the **fal Agent SDK**
(`@fal-ai/client@1.11.0-alpha.4`, `agent.stream()`).

**By:** Gautham Krishna S · Portfolio: https://gaaautams.github.io · GitHub: https://github.com/gaaautams

## Live demo

**https://gaaautams.github.io/gostudio-creative-agent/**

GitHub Pages is static hosting (no Node server), so on the live page the
browser generates images itself via **Pollinations — real free generation,
no key** (verified live 2026-12-23: `image.pollinations.ai/prompt/{prompt}`
returns 200 `image/jpeg`; free limit ~1 image per 45 seconds per network).
Video models on Pollinations need a paid key, so video returns a clearly
labelled sample. Keys pasted in the sidebar are still stored only in
localStorage. For real fal Agent SDK generation (primary path per the
brief), run the server locally below — the server path is always tried
first when present.

## Run it

```bash
npm install
npm start          # http://localhost:3000
```

No key needed to try it — without one, images are **really generated free
by Pollinations** (no key, rate-limited ~1/45s). For fal Agent generation
(the brief's primary path), either:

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
- Provider order in `server.mjs`: **fal → NVIDIA → Pollinations**. If fal
  errors (e.g. empty balance), image requests retry on NVIDIA (if a key is
  present) and then on free Pollinations automatically, and the thread says
  which provider produced the result.
- NVIDIA path is image-only (no video/editing) and calls
  `POST https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b`
  with `cfg_scale:1`, `steps:4` (the older FLUX.1-schnell/dev endpoints
  reached end-of-life on 2026-12-06 and now return HTTP 410 — verified live;
  klein-4b is the current free lane); the JPEG comes back as
  `artifacts[0].base64` and is rendered as a data URL. Override the model
  with `NVIDIA_MODEL`. Free tier is rate-limited — fine for testing, not a
  production plan, and it does not replace fal for the actual assignment.

### Free alternative: Pollinations (no key at all)

fal is primary per the brief, but it needs paid credit. As a free
alternative that still produces **real** generations (not samples),
**Pollinations** is wired in as the last provider, on both the server and
the static GitHub Pages page:

- `GET https://image.pollinations.ai/prompt/{prompt}?width=1024&height=1024&seed={seed}&nologo=true`
  — verified live 2026-12-23 (200, `image/jpeg`, model `sana`). The seed
  makes each result unique/reproducible and is shown in the thread.
- Free limit is about **1 image per 45 seconds** per network; beyond that
  the API returns HTTP 402 `FREE_LIMIT`, which the server surfaces as a
  clear "wait and retry" message instead of a broken image.
- Pollinations **video** models require a paid key, so video requests on
  the free path return a clearly labelled sample video. Real video comes
  from the fal path.
- It does not replace fal: no agentic model choice, no editing of attached
  media, no video. It exists so the full product loop can be evaluated
  for free when fal credit is unavailable.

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
6. **Free real generation without fal credit** — Pollinations generates real
   images with no key at all (rate-limited), and a free NVIDIA NIM key gives
   FLUX images too, so a reviewer can evaluate the product end-to-end without
   spending. fal stays primary per the brief; these are fallbacks, and the
   thread always names the provider that produced a result.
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
    or `pollinationsStream()` (real free generation, no key; server verifies
    the image URL so a 402 free-limit is reported honestly) emit the same
    snapshot shape. fal errors fall through NVIDIA → Pollinations, so a
    generation never dead-ends; the thread names the provider used.
- `public/index.html` — single-file UI (no build step = nothing to break in
  review). Reads the SSE stream, replaces the live agent bubble per snapshot,
  renders image/video + download, saves chats to localStorage. Also holds the
  clarifying-question flow, photo/video attach + edit mode, and the static
  client-side Pollinations fallback used on GitHub Pages.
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
