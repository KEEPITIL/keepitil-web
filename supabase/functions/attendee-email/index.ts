// KEEPITIL: Supabase Edge Function attendee-email. DRAFT, NOT DEPLOYED (NEXUSMAC 2026-12-05, gap G15). See DEPLOY.md.
// POST { slug, subject, body } with the organizer's own access token: emails that event's attendees (paid orders + RSVPs) one by one through Resend.
// GET/POST ?u=1&e=..&o=..&t=.. : a signed unsubscribe link from one of those emails (one-click POST per RFC 8058, or a click in the browser).
// Who, how often and how much is decided in SQL (kil_attendee_email_prepare, migration 20261205120000_attendee_email): the caller must own the event,
// 3 sends per event and 10 per organizer per day, max 2,000 recipients, opted-out addresses never included.
// OFF unless ATTENDEE_EMAIL_ENABLED = "1". Secrets: RESEND_API_KEY, ATTENDEE_EMAIL_FROM (a verified sender, e.g. "KEEPITIL Events <events@keepitil.com>"),
// ATTENDEE_EMAIL_SECRET (signs unsubscribe links; falls back to the service role key). verify_jwt = false (the unsubscribe link has no session);
// the send path checks the JWT itself through the RPC.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { readInput, buildEmail, unsubUrl, verifyUnsub, chunks } from "./message.mjs";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("ATTENDEE_EMAIL_FROM") ?? "";
const SECRET = Deno.env.get("ATTENDEE_EMAIL_SECRET") || SVC;
const ENABLED = Deno.env.get("ATTENDEE_EMAIL_ENABLED") === "1";
const SELF = SB_URL + "/functions/v1/attendee-email";
const ORIGINS = new Set(["https://keepitil.com", "https://www.keepitil.com"]);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const cors = (o: string | null) => ({
  "Access-Control-Allow-Origin": o && ORIGINS.has(o) ? o : "https://keepitil.com",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Vary": "Origin", "Cache-Control": "no-store",
});
const page = (msg: string, st = 200) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>KEEPITIL</title>` +
  `<body style="font-family:system-ui,sans-serif;max-width:520px;margin:60px auto;padding:0 20px;line-height:1.5"><h1 style="font-size:1.3rem">KEEPITIL</h1><p>${msg}</p><p><a href="https://keepitil.com">keepitil.com</a></p></body>`,
  { status: st, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const h = cors(req.headers.get("origin"));
  const json = (b: unknown, st = 200) => new Response(JSON.stringify(b), { status: st, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const admin = createClient(SB_URL, SVC, { auth: { persistSession: false } });

  // ── unsubscribe (works even when sending is switched off, so every link ever sent keeps working)
  if (url.searchParams.get("u") === "1") {
    const who = await verifyUnsub(SECRET, url.searchParams);
    if (!who) return page("This unsubscribe link is not valid. Email info@keepitil.com and we will remove you by hand.", 400);
    const { data, error } = await admin.rpc("kil_email_optout", { p_email: who.email, p_owner: who.owner });
    if (error || !data?.ok) return page("We could not save that. Please try the link again, or email info@keepitil.com.", 500);
    return req.method === "POST" ? new Response("ok", { status: 200 }) : page(`Done. You will not get emails from ${who.owner.replace(/[<>&"]/g, "")} on KEEPITIL any more.`);
  }

  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!ENABLED) return json({ error: "not_enabled", message: "Emailing attendees is not switched on yet." }, 503);
  if (!RESEND || !FROM) return json({ error: "not_configured", message: "Email is not set up yet." }, 503);
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || auth === "Bearer " + ANON) return json({ error: "not_authenticated", message: "Sign in first." }, 401);

  const input = readInput(await req.json().catch(() => null));
  if ("error" in input) return json({ error: input.error, message: "Check the subject and message, then try again." }, 400);

  // ownership, limits, opt-outs and the recipient list: decided in SQL as the organizer (their own JWT)
  const asUser = createClient(SB_URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: prep, error: perr } = await asUser.rpc("kil_attendee_email_prepare", { p_slug: input.slug, p_subject: input.subject, p_body: input.body });
  if (perr || !prep) return json({ error: "server", message: "Could not send. Please try again." }, 500);
  if (prep.error) return json({ error: prep.error, message: prep.message }, prep.error === "forbidden" ? 403 : prep.error === "rate_limited" ? 429 : 400);

  // reply-to: the organizer's public booking address when they set one; never their sign-in email
  const { data: meta } = await admin.from("profile_meta").select("book_email").eq("slug", prep.event.owner_handle).maybeSingle();
  const replyTo = EMAIL.test(String(meta?.book_email ?? "").trim()) ? String(meta!.book_email).trim() : "";

  let sent = 0, failed = 0;
  for (const group of chunks(prep.recipients as string[])) {
    const mails = await Promise.all(group.map(async (to) => buildEmail({
      from: FROM, replyTo, to, subject: prep.subject, body: prep.body, event: prep.event,
      unsubscribe: await unsubUrl(SELF, SECRET, to, prep.event.owner_handle),
    })));
    const r = await fetch("https://api.resend.com/emails/batch", {
      method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify(mails),
    }).catch(() => null);
    if (r && r.ok) sent += group.length; else { failed += group.length; console.error("attendee-email batch failed", r?.status ?? "network"); }
  }
  await admin.rpc("kil_attendee_email_finish", { p_send: prep.send_id, p_sent: sent, p_failed: failed });
  if (!sent) return json({ error: "send_failed", message: "The email did not go out. Please try again later." }, 502);
  return json({ ok: true, sent, failed });
});
