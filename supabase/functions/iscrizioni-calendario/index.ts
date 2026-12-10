// =====================================================================
//  SBUBBIKERS — promemoria iscrizioni nel calendario del telefono
//  (Supabase Edge Function "iscrizioni-calendario", Verify JWT DISATTIVATO)
//
//  Ogni gestore delle iscrizioni ha un link segreto personale:
//    https://<progetto>.supabase.co/functions/v1/iscrizioni-calendario?t=<token>
//  Il calendario (Google, iPhone, Outlook) lo legge da solo ogni qualche ora.
//  Per ogni gara o circuito con richieste in attesa crea un evento
//  "Iscrivi entro…" il giorno prima della scadenza dello scaglione di quota,
//  con due avvisi (il giorno prima alle 9 e la mattina stessa alle 8).
//  Se il gestore perde il permesso, il link smette di funzionare.
// =====================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const APP_URL = Deno.env.get("APP_URL") || "https://app.sbubbikers.com";

type Quota = { scadenza: string | null; importo: number };
type Richiesta = { id: string; gara_id: string | null; circuito_id: string | null; created_at: string;
  socio: { nome: string; cognome: string } | null };

// chiave di servizio: nuove chiavi (sb_secret_…) oppure la vecchia service_role
function chiaveServizio() {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default; if (k) return k; } catch { /* ignora */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
const giorno = (s: string) => new Date(s + "T00:00:00Z");
const piu = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const euro = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
// righe iCal lunghe al massimo 75 byte
function piega(riga: string) {
  const out: string[] = []; let cur = ""; let len = 0;
  for (const ch of riga) {
    const b = new TextEncoder().encode(ch).length;
    if (len + b > 73) { out.push(cur); cur = " "; len = 1; }
    cur += ch; len += b;
  }
  out.push(cur);
  return out.join("\r\n");
}

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get("t") || "";
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response("Link non valido", { status: 404 });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, chiaveServizio(), { auth: { persistSession: false } });

  // chi è il gestore e ha ancora il permesso?
  const { data: tok, error: errTok } = await sb.from("calendario_token").select("socio_id, socio:soci(attivo, ruolo, permessi!permessi_socio_id_fkey(modulo))").eq("token", token).maybeSingle();
  if (errTok) { console.error("calendario_token:", errTok.message); return new Response("Errore temporaneo, riprova più tardi", { status: 503 }); }
  // deno-lint-ignore no-explicit-any
  const s: any = tok?.socio;
  const ok = s?.attivo && (["admin", "superadmin"].includes(s.ruolo) || (s.permessi || []).some((p: { modulo: string }) => p.modulo === "iscrizioni"));
  if (!ok) return new Response("Link non più valido", { status: 404 });

  const [{ data: rich }, { data: gare }, { data: circ }, { data: quote }] = await Promise.all([
    sb.from("richieste_iscrizione").select("id, gara_id, circuito_id, created_at, socio:soci!richieste_iscrizione_socio_id_fkey(nome, cognome)").eq("stato", "richiesta"),
    sb.from("gare").select("id, nome, data, link"),
    sb.from("circuiti").select("id, nome, link"),
    sb.from("quote_iscrizione").select("gara_id, circuito_id, scadenza, importo"),
  ]);

  const oggi = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const gruppi = new Map<string, Richiesta[]>();
  for (const r of (rich || []) as unknown as Richiesta[]) {
    const k = r.gara_id ? `g:${r.gara_id}` : `c:${r.circuito_id}`;
    gruppi.set(k, [...(gruppi.get(k) || []), r]);
  }

  const eventi: string[] = [];
  const ora = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  for (const [k, lista] of gruppi) {
    const [tipo, id] = k.split(":");
    const ev = tipo === "g" ? (gare || []).find((g) => g.id === id) : (circ || []).find((c) => c.id === id);
    if (!ev) continue;
    const q = ((quote || []) as (Quota & { gara_id: string | null; circuito_id: string | null })[])
      .filter((x) => (tipo === "g" ? x.gara_id : x.circuito_id) === id)
      .sort((a, b) => (a.scadenza || "9999").localeCompare(b.scadenza || "9999"));
    // primo scaglione ancora valido (la sua scadenza non è passata)
    const att = q.find((x) => x.scadenza && giorno(x.scadenza) >= oggi);
    const dopo = att ? q[q.indexOf(att) + 1] : null;
    let entro: Date;
    let titolo: string;
    if (att) {
      entro = piu(giorno(att.scadenza!), -1);
      if (entro < oggi) entro = oggi;
      titolo = `Iscrivi ${lista.length} a ${ev.nome}` + (dopo ? ` (poi +${euro(dopo.importo - att.importo)})` : "");
    } else {
      // nessuno scaglione con data: promemoria per domani mattina
      entro = piu(oggi, 1);
      titolo = `Iscrizioni da fare: ${ev.nome} (${lista.length})`;
    }
    const nomi = lista.map((r) => `${r.socio?.cognome ?? ""} ${r.socio?.nome ?? ""}`.trim()).join(", ");
    const descr = [
      `Richieste in attesa: ${nomi}`,
      att ? `Quota ${euro(att.importo)} entro il ${giorno(att.scadenza!).toLocaleDateString("it-IT", { timeZone: "UTC" })}` : "Quote non inserite nell'app",
      // deno-lint-ignore no-explicit-any
      (ev as any).link ? `Iscrizioni: ${(ev as any).link}` : "",
      `App: ${APP_URL}/?tab=gare`,
    ].filter(Boolean).join("\n");
    eventi.push([
      "BEGIN:VEVENT",
      `UID:sbb-iscr-${tipo}-${id}@sbubbikers`,
      `DTSTAMP:${ora}`,
      `DTSTART;VALUE=DATE:${ymd(entro)}`,
      `DTEND;VALUE=DATE:${ymd(piu(entro, 1))}`,
      piega(`SUMMARY:${esc("🏁 " + titolo)}`),
      piega(`DESCRIPTION:${esc(descr)}`),
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Iscrizioni Sbubbikers", "TRIGGER:-PT15H", "END:VALARM",
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Iscrizioni Sbubbikers", "TRIGGER:PT8H", "END:VALARM",
      "END:VEVENT",
    ].join("\r\n"));
  }

  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Sbubbikers//Iscrizioni//IT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Sbubbikers · iscrizioni da fare", "X-PUBLISHED-TTL:PT3H", "REFRESH-INTERVAL;VALUE=DURATION:PT3H",
    ...eventi, "END:VCALENDAR", "",
  ].join("\r\n");
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store" } });
});
