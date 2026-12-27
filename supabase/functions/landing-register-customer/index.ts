import { challengeAction, consentVersion, customerContact } from "../shared/customer-data.js";

const allowedOrigins = new Set(
  (Deno.env.get("CUSTOMER_SIGNUP_ORIGINS") ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
);
const turnstileSecret = Deno.env.get("TURNSTILE_SECRET_KEY");
const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const maxBodyBytes = 4096;

async function readBody(request: Request): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > maxBodyBytes) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) return null;
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  const headers = new Headers({ "Cache-Control": "no-store", "Vary": "Origin" });
  const respond = (status: number, code: string) =>
    Response.json({ code }, { status, headers });

  if (!origin || !allowedOrigins.has(origin)) return respond(403, "forbidden");
  headers.set("Access-Control-Allow-Origin", origin);
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "content-type");
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "POST") return respond(405, "method");
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return respond(415, "invalid");
  }
  if (!turnstileSecret || !supabaseUrl || !serviceKey) return respond(503, "unavailable");

  const data = await readBody(request) as Record<string, unknown> | null;
  const contact = customerContact(data);
  if (!data || !contact || typeof data.subscribed !== "boolean" || data.consent_version !== consentVersion) {
    return respond(400, "invalid");
  }
  if (typeof data.challenge !== "string" || !data.challenge.trim() || data.challenge.length > 2048) {
    return respond(400, "challenge");
  }

  try {
    const verification = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: turnstileSecret, response: data.challenge }),
      signal: AbortSignal.timeout(5000),
    });
    if (!verification.ok) return respond(503, "unavailable");
    const result = await verification.json();
    if (!result.success || result.action !== challengeAction || result.hostname !== new URL(origin).hostname) {
      return respond(400, "challenge");
    }

    const registration = await fetch(new URL("/rest/v1/rpc/landing_register_customer", supabaseUrl), {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ...contact, subscribed: data.subscribed, consent_version: consentVersion }),
      signal: AbortSignal.timeout(5000),
    });
    if (!registration.ok) return respond(503, "unavailable");
    const accepted = await registration.json();
    if (accepted === true) return respond(200, "received");
    return accepted === false ? respond(429, "limit") : respond(503, "unavailable");
  } catch {
    return respond(503, "unavailable");
  }
});
