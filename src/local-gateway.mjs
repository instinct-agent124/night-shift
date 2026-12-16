/**
 * A tiny local OpenAI-compatible gateway.
 *
 * Omega names the model in a way a public anonymous endpoint does not recognise, so the crew talks to
 * this gateway on localhost and the gateway forwards the call upstream with the model name the
 * endpoint accepts. Nothing secret is involved: the upstream endpoint needs no key.
 *
 *   node src/local-gateway.mjs   (PORT=8787 UPSTREAM=https://text.pollinations.ai/openai)
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT || 8787);
const UPSTREAM = process.env.UPSTREAM || "https://text.pollinations.ai/openai";
const UPSTREAM_MODEL = process.env.UPSTREAM_MODEL || "openai";

/** Anything that reaches a log line is stripped of control characters first. */
const clean = (value) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "?");

export function startGateway({ port = Number(process.env.PORT || 0), upstream = UPSTREAM, upstreamModel = UPSTREAM_MODEL } = {}) {
const server = createServer(async (req, res) => {
  if (req.url?.startsWith("/v1/models") || req.url?.startsWith("/models")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: "openai", object: "model", owned_by: "local-gateway" }] }));
    return;
  }
  if (!/^\/(v1\/)?chat\/completions/.test(req.url || "")) {
    res.writeHead(404).end("not found");
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  let body = {};
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { body = {}; }
  if (process.env.GATEWAY_LOG) {
    console.log("IN", clean(req.method), clean(req.url), "model=", clean(body.model), "stream=", clean(body.stream), "keys=", clean(Object.keys(body).join(",")));
  }
  // Forward only the fields the upstream understands; the rest are what makes it pick a route it refuses.
  body = {
    model: upstreamModel,
    messages: body.messages,
    stream: Boolean(body.stream),
    ...(body.tools ? { tools: body.tools } : {}),
    ...(body.tool_choice ? { tool_choice: body.tool_choice } : {})
  };
  delete body.stream_options;
  if (body.stream) body.stream = true;

  try {
    const upstreamRes = await fetch(upstream, {
      method: "POST",
      headers: { "content-type": "application/json", accept: body.stream ? "text/event-stream" : "application/json" },
      body: JSON.stringify(body)
    });
    res.writeHead(upstreamRes.status, {
      "content-type": upstreamRes.headers.get("content-type") || "application/json",
      "cache-control": "no-cache"
    });
    if (!upstreamRes.body) { res.end(); return; }
    const rewrite = (text) => text.replace(/"model"\s*:\s*"[^"]*"/g, `"model":"${upstreamModel}"`);
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const part of upstreamRes.body) {
      buffer += decoder.decode(part, { stream: true });
      // Keep a partial line in the buffer; rewrite only complete lines so a JSON chunk is never split.
      const cut = buffer.lastIndexOf("\n");
      if (cut === -1) continue;
      res.write(rewrite(buffer.slice(0, cut + 1)));
      buffer = buffer.slice(cut + 1);
    }
    if (buffer) res.write(rewrite(buffer));
    res.end();
  } catch (error) {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: String(error?.message || error) } }));
  }
});

  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => {
      const actual = server.address().port;
      resolve({ server, url: `http://127.0.0.1:${actual}`, port: actual });
    })
  );
}

if (process.argv[1]?.endsWith("local-gateway.mjs")) {
  const { url } = await startGateway();
  console.log(`gateway on ${url} -> ${UPSTREAM}`);
}
