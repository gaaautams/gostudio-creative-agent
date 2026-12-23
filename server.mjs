// GoStudio assignment server: static files + /api/generate (SSE)
// Provider order: fal Agent SDK (primary, per brief) -> NVIDIA NIM FLUX
// (free key, image only) -> Pollinations (real free generation, no key,
// rate-limited ~1 image/45s; video models there need a paid key, so video
// falls back to a clearly labelled sample).
// Keys stay server-side: from env, or per-request headers sent by the
// user's own browser (stored only in their localStorage).
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createFalClient } from "@fal-ai/client";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "public");
const PORT = process.env.PORT || 3000;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };

const send = (res, code, body, type = "application/json") => {
  res.writeHead(code, { "Content-Type": type });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};

// Turn an AgentResponseView snapshot into the small shape the UI renders.
function normalizeSnap(snap) {
  const media = [];
  for (const a of snap.artifacts || []) {
    for (const f of a.files || []) {
      if (f.url) media.push({ url: f.url, kind: a.media_type || (f.mime_type?.startsWith("video") ? "video" : "image") });
    }
  }
  return {
    status: snap.status,
    text: snap.output_text || "",
    media,
    pending: (snap.pending_inputs || []).map((p) => p.prompt).filter(Boolean),
    error: snap.error?.message || null,
  };
}

// Pollinations: real free generation, no key. Verified live 2026-12-23:
// GET image.pollinations.ai/prompt/{prompt} -> 200 image/jpeg
// (x-model-used: sana). Free limit ~1 image / 45s per network (HTTP 402
// FREE_LIMIT beyond that). Video models on Pollinations need a paid key,
// so video returns a clearly labelled sample instead of pretending.
async function pollinationsStream(prompt, emit) {
  const wantsVideo = /\b(video|animate|animation|clip|reel)\b/i.test(prompt);
  emit({ status: "in_progress", text: "Pollinations (free): planning your creative…", media: [], pending: [] });
  if (wantsVideo) {
    await new Promise((r) => setTimeout(r, 900));
    emit({ status: "completed", text: `Here's a sample video for: “${prompt}” (sample only — free Pollinations video needs a paid key; add fal credit for real video)`,
           media: [{ url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4", kind: "video" }], pending: [] });
    return;
  }
  const seed = Date.now() % 1000000;
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&seed=${seed}&nologo=true`;
  emit({ status: "in_progress", text: "Pollinations (free): generating your image…", media: [], pending: [] });
  // Verify server-side so a rate-limit (402) is reported honestly, not as a broken image.
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`Pollinations ${res.status}: free limit reached (about 1 image per 45 seconds) — wait a moment and retry, or add a fal key`);
  emit({ status: "completed", text: `Here's your image for: “${prompt}” (generated free by Pollinations, seed ${seed})`,
         media: [{ url, kind: "image" }], pending: [] });
}

// NVIDIA NIM fallback: FLUX.2-klein-4b on the hosted GenAI endpoint.
// Free developer key (nvapi-...) from build.nvidia.com; rate-limited.
// Docs: POST https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b
// (FLUX.1-schnell/dev endpoints reached end-of-life 2026-12-06 -> HTTP 410,
// verified live; klein-4b is the current free lane.)
// Body: prompt, cfg_scale:1, steps<=4, no mode field (endpoint rejects extras).
// Response: artifacts[0].base64 = JPEG. Model overridable via NVIDIA_MODEL.
async function nvidiaStream(prompt, key, emit) {
  const model = process.env.NVIDIA_MODEL || "black-forest-labs/flux.2-klein-4b";
  emit({ status: "in_progress", text: `NVIDIA NIM fallback: generating image with ${model.split("/").pop()}…`, media: [], pending: [] });
  const res = await fetch(`https://ai.api.nvidia.com/v1/genai/${model}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, cfg_scale: 1, width: 1024, height: 1024, steps: 4 }),
    signal: AbortSignal.timeout(120000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`NVIDIA NIM ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  const art = data.artifacts?.[0];
  if (!art?.base64) throw new Error(art?.finishReason === "CONTENT_FILTERED" ? "NVIDIA safety filter blocked this prompt" : "NVIDIA NIM returned no image");
  emit({ status: "completed", text: `Here's your image for: \u201c${prompt}\u201d (NVIDIA NIM FLUX fallback)`,
         media: [{ url: `data:image/jpeg;base64,${art.base64}`, kind: "image" }], pending: [] });
}

async function generate(req, res) {
  let body = "";
  for await (const chunk of req) body += chunk;
  const { prompt, imageUrl, videoUrl, style, edit } = JSON.parse(body || "{}");
  if (!prompt?.trim()) return send(res, 400, { error: "prompt required" });

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  const emit = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const basePrompt = edit ? `Edit the attached ${videoUrl ? "video" : "image"}: ${prompt}` : prompt;
  const fullPrompt = style ? `${basePrompt}. Style: ${style}.` : basePrompt;

  const falKey = process.env.FAL_KEY || req.headers["x-fal-key"];
  const nvidiaKey = process.env.NVIDIA_API_KEY || req.headers["x-nvidia-key"];
  const wantsVideo = /\b(video|animate|animation|clip|reel)\b/i.test(fullPrompt);
  try {
    if (falKey) {
      try {
        const fal = createFalClient({ credentials: falKey });
        const content = [{ type: "input_text", text: fullPrompt }];
        if (imageUrl) content.push({ type: "input_image", image_url: imageUrl });
        // fal Agent SDK supported parts: input_text, input_image, input_file
        // (file_url) — attached/pasted videos go as input_file for editing.
        if (videoUrl) content.push({ type: "input_file", file_url: videoUrl });
        // agent.stream yields complete snapshots; UI replaces state each time.
        for await (const snap of fal.agent.stream({ input: [{ role: "user", content }] })) {
          emit(normalizeSnap(snap));
        }
      } catch (falErr) {
        // e.g. fal balance empty: fall back to free providers, never a dead end.
        emit({ status: "in_progress", text: `fal unavailable (${falErr.message}); trying free fallback…`, media: [], pending: [] });
        if (nvidiaKey && !wantsVideo) {
          try { await nvidiaStream(fullPrompt, nvidiaKey, emit); }
          catch { await pollinationsStream(fullPrompt, emit); }
        } else {
          await pollinationsStream(fullPrompt, emit);
        }
      }
    } else if (nvidiaKey && !wantsVideo) {
      try { await nvidiaStream(fullPrompt, nvidiaKey, emit); }
      catch { await pollinationsStream(fullPrompt, emit); }
    } else {
      await pollinationsStream(fullPrompt, emit);
    }
  } catch (e) {
    emit({ status: "failed", text: "", media: [], pending: [], error: e.message || "Generation failed" });
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/api/generate") return await generate(req, res);
    if (req.url === "/api/health") return send(res, 200, { ok: true, fal: !!process.env.FAL_KEY, nvidia: !!process.env.NVIDIA_API_KEY, pollinations: true });
    const path = normalize(join(ROOT, req.url === "/" ? "index.html" : req.url.split("?")[0]));
    if (!path.startsWith(ROOT)) return send(res, 403, { error: "forbidden" });
    const data = await readFile(path);
    send(res, 200, data.toString(), MIME[extname(path)] || "application/octet-stream");
  } catch {
    send(res, 404, { error: "not found" });
  }
});
server.listen(PORT, () => console.log(`GoStudio Creative Agent → http://localhost:${PORT} (${process.env.FAL_KEY ? "fal live" : process.env.NVIDIA_API_KEY ? "NVIDIA NIM fallback" : "Pollinations free"})`));
