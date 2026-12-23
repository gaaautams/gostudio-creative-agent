// GoStudio assignment server: static files + /api/generate (SSE)
// The fal key stays server-side: from FAL_KEY env, or per-request header
// sent by the user's own browser (stored only in their localStorage).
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

// No key -> demo mode so reviewers can try the full UX without credits.
async function demoStream(prompt, emit) {
  const wantsVideo = /\b(video|animate|animation|clip|reel)\b/i.test(prompt);
  emit({ status: "in_progress", text: "Demo mode: planning your creative…", media: [], pending: [] });
  await new Promise((r) => setTimeout(r, 900));
  emit({ status: "in_progress", text: "Demo mode: generating… (add a fal key for real generation)", media: [], pending: [] });
  await new Promise((r) => setTimeout(r, 900));
  const media = wantsVideo
    ? [{ url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4", kind: "video" }]
    : [{ url: `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&seed=${Date.now() % 100000}`, kind: "image" }];
  emit({ status: "completed", text: `Here's your ${wantsVideo ? "video" : "image"} for: “${prompt}” (demo result)`, media, pending: [] });
}

async function generate(req, res) {
  let body = "";
  for await (const chunk of req) body += chunk;
  const { prompt, imageUrl, style } = JSON.parse(body || "{}");
  if (!prompt?.trim()) return send(res, 400, { error: "prompt required" });

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  const emit = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const fullPrompt = style ? `${prompt}. Style: ${style}.` : prompt;

  const key = process.env.FAL_KEY || req.headers["x-fal-key"];
  try {
    if (!key) {
      await demoStream(fullPrompt, emit);
    } else {
      const fal = createFalClient({ credentials: key });
      const content = [{ type: "input_text", text: fullPrompt }];
      if (imageUrl) content.push({ type: "input_image", image_url: imageUrl });
      // agent.stream yields complete snapshots; UI replaces state each time.
      for await (const snap of fal.agent.stream({ input: [{ role: "user", content }] })) {
        emit(normalizeSnap(snap));
      }
    }
  } catch (e) {
    emit({ status: "failed", text: "", media: [], pending: [], error: e.message || "Generation failed" });
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/api/generate") return await generate(req, res);
    if (req.url === "/api/health") return send(res, 200, { ok: true, demo: !process.env.FAL_KEY });
    const path = normalize(join(ROOT, req.url === "/" ? "index.html" : req.url.split("?")[0]));
    if (!path.startsWith(ROOT)) return send(res, 403, { error: "forbidden" });
    const data = await readFile(path);
    send(res, 200, data.toString(), MIME[extname(path)] || "application/octet-stream");
  } catch {
    send(res, 404, { error: "not found" });
  }
});
server.listen(PORT, () => console.log(`GoStudio Creative Agent → http://localhost:${PORT} ${process.env.FAL_KEY ? "(fal live)" : "(demo mode)"}`));
