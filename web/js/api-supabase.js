// Accesso ai dati reali su Supabase
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const USCITA_SELECT =
  "id,socio_id,data_ora,km,dislivello,andatura,note,link_percorso,annullata," +
  "tipo:tipi_bici(id,nome,emoji),luogo:luoghi(id,nome,link_mappa,lat,lon)," +
  "autore:soci!uscite_socio_id_fkey(nome,cognome)," +
  "partecipanti(socio_id,socio:soci(nome,cognome))";

function traduci(msg = "") {
  if (msg.includes("duplicate key")) return "Esiste già un elemento con questo nome";
  if (msg.includes("foreign key")) return "Elemento in uso, non si può eliminare";
  if (msg.includes("row-level security") || msg.includes("permission denied")) return "Permesso negato";
  if (msg.includes("Failed to fetch")) return "Connessione assente, riprova";
  return msg;
}

function descrizioneDispositivo() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Altro";
  return `${os} · ${new Date().toLocaleDateString("it-IT")}`;
}

export function createApi(cfg) {
  const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  let me = null;

  const ok = ({ data, error }) => {
    if (error) throw new Error(traduci(error.message));
    return data;
  };

  async function loadMe() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return (me = null);
    const { data, error } = await sb
      .from("dispositivi")
      .select("socio:soci(id,nome,cognome,ruolo,attivo)")
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (error || !data?.socio?.attivo) return (me = null);
    me = { ...data.socio, permessi: [] };
    // moduli che il socio può gestire (se la migrazione non c'è ancora, nessuno)
    const p = await sb.from("permessi").select("modulo").eq("socio_id", me.id);
    if (!p.error) me.permessi = (p.data || []).map((x) => x.modulo);
    return me;
  }

  const RICH_SELECT = "*,gara:gare(id,nome,data,link,categoria),circuito:circuiti(id,nome,link,categoria)";

  const normUscita = (u) => ({
    ...u,
    partecipanti: (u.partecipanti || []).map((p) => ({ socio_id: p.socio_id, ...p.socio })),
  });

  return {
    demo: false,
    get me() { return me; },
    init: loadMe,

    async riscatta(codice) {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) {
        const r = await sb.auth.signInAnonymously();
        if (r.error) throw new Error("Accesso non disponibile: " + r.error.message);
      }
      ok(await sb.rpc("riscatta_invito", { p_codice: codice, p_descrizione: descrizioneDispositivo() }));
      return loadMe();
    },

    async esci() {
      const { data: { session } } = await sb.auth.getSession();
      if (session) await sb.from("dispositivi").delete().eq("user_id", session.user.id);
      await sb.auth.signOut();
      me = null;
    },

    // ----- dati di base
    tipiBici: async () => ok(await sb.from("tipi_bici").select("*").order("ordine")),
    luoghi: async () => ok(await sb.from("luoghi").select("*").order("ordine").order("nome")),

    compleanni: async (giorni = 7) => ok(await sb.rpc("compleanni", { p_giorni: giorni })),

    // ----- gare
    async gare() {
      const oggi = new Date(); const d = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}-${String(oggi.getDate()).padStart(2, "0")}`;
      const rows = ok(await sb.from("gare").select("*,adesioni:gare_adesioni(socio_id,stato,socio:soci(nome,cognome))").gte("data", d).order("data").order("nome"));
      return rows.map((g) => ({ ...g, adesioni: (g.adesioni || []).map((a) => ({ socio_id: a.socio_id, stato: a.stato, ...a.socio })) }));
    },
    async aderisciGara(id, stato) {
      if (!stato) return ok(await sb.from("gare_adesioni").delete().eq("gara_id", id).eq("socio_id", me.id));
      return ok(await sb.from("gare_adesioni").upsert({ gara_id: id, socio_id: me.id, stato }, { onConflict: "gara_id,socio_id" }));
    },
    async salvaGara({ id, ...dati }) {
      if (id) return ok(await sb.from("gare").update(dati).eq("id", id));
      return ok(await sb.from("gare").insert({ ...dati, creato_da: me.id }));
    },
    async cercaGareFonte(fonte_id, regione) {
      const { data, error } = await sb.functions.invoke("gare-import", { body: { fonte_id, regione } });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* ignora */ }
        throw new Error(msg);
      }
      return data.gare;
    },
    async inserisciGare(lista) { return ok(await sb.from("gare").insert(lista.map((g) => ({ ...g, creato_da: me.id })))); },
    fontiGare: async () => ok(await sb.from("fonti_gare").select("*").order("categoria").order("nome")),
    async salvaFonte({ id, ...d }) { return ok(id ? await sb.from("fonti_gare").update(d).eq("id", id) : await sb.from("fonti_gare").insert(d)); },
    eliminaFonte: async (id) => ok(await sb.from("fonti_gare").delete().eq("id", id)),
    segnaFonteControllata: async (id) => ok(await sb.from("fonti_gare").update({ ultimo_controllo: new Date().toISOString() }).eq("id", id)),
    eliminaGara: async (id) => ok(await sb.from("gare").delete().eq("id", id)),

    // ----- iscrizioni alle gare
    async impostazioni() {
      const { data, error } = await sb.from("impostazioni").select("chiave,valore");
      if (error) return {};
      return Object.fromEntries(data.map((r) => [r.chiave, r.valore]));
    },
    salvaImpostazione: async (chiave, valore) => ok(await sb.from("impostazioni").update({ valore }).eq("chiave", chiave)),
    // dati per il calendario: circuiti, scaglioni, conteggi e le mie richieste (null se la migrazione non c'è)
    async datiIscrizioni() {
      const [c, q, n, r] = await Promise.all([
        sb.from("circuiti").select("*").eq("attivo", true).order("nome"),
        sb.from("quote_iscrizione").select("*"),
        sb.rpc("conteggio_iscrizioni"),
        sb.from("richieste_iscrizione").select(RICH_SELECT).eq("socio_id", me.id).order("created_at", { ascending: false }).limit(200),
      ]);
      if (c.error || q.error) return null;
      const num = (x) => (x == null ? null : Number(x));
      return {
        circuiti: c.data,
        quote: q.data.map((x) => ({ ...x, importo: Number(x.importo) })),
        conteggi: n.error ? [] : n.data,
        mie: r.error ? [] : r.data.map((x) => ({ ...x, quota_prevista: num(x.quota_prevista), importo: num(x.importo), spese: num(x.spese) })),
      };
    },
    richiediIscrizione: async ({ gara_id, circuito_id, nota }) =>
      ok(await sb.rpc("richiedi_iscrizione", { p_gara: gara_id || null, p_circuito: circuito_id || null, p_accetto: true, p_nota: nota || null })),
    annullaRichiesta: async (id) => ok(await sb.rpc("annulla_richiesta_iscrizione", { p_id: id })),
    segnalaBonifico: async (id) => ok(await sb.rpc("segnala_bonifico", { p_id: id })),
    async tutteRichieste() {
      const rows = ok(await sb.from("richieste_iscrizione").select(RICH_SELECT + ",socio:soci!richieste_iscrizione_socio_id_fkey(nome,cognome)")
        .order("created_at").limit(1000));
      const num = (x) => (x == null ? null : Number(x));
      return rows.map((x) => ({ ...x, quota_prevista: num(x.quota_prevista), importo: num(x.importo), spese: num(x.spese) }));
    },
    aggiornaRichiesta: async (id, patch) => ok(await sb.from("richieste_iscrizione").update(patch).eq("id", id)),
    segnaIscritti: async (ids, importo, spese) =>
      ok(await sb.from("richieste_iscrizione").update({ stato: "iscritto", importo, spese }).in("id", ids).eq("stato", "richiesta")),
    eliminaRichiesta: async (id) => ok(await sb.from("richieste_iscrizione").delete().eq("id", id)),
    async salvaQuote({ gara_id, circuito_id }, righe) {
      const col = gara_id ? "gara_id" : "circuito_id", id = gara_id || circuito_id;
      ok(await sb.from("quote_iscrizione").delete().eq(col, id));
      if (righe.length) ok(await sb.from("quote_iscrizione").insert(righe.map((r) => ({ [col]: id, scadenza: r.scadenza || null, importo: r.importo }))));
    },
    async salvaCircuito({ id, ...d }) {
      return ok(id ? await sb.from("circuiti").update(d).eq("id", id).select("id").single() : await sb.from("circuiti").insert(d).select("id").single()).id;
    },
    async linkCalendario(rigenera = false) {
      const t = ok(await sb.rpc("mio_link_calendario", { p_rigenera: rigenera }));
      return `${cfg.SUPABASE_URL.replace(/\/$/, "")}/functions/v1/iscrizioni-calendario?t=${t}`;
    },

    // ----- permessi per modulo (solo admin)
    tuttiPermessi: async () => ok(await sb.from("permessi").select("socio_id,modulo")),
    async impostaPermesso(socioId, modulo, si) {
      if (si) return ok(await sb.from("permessi").upsert({ socio_id: socioId, modulo, assegnato_da: me.id }, { onConflict: "socio_id,modulo", ignoreDuplicates: true }));
      return ok(await sb.from("permessi").delete().eq("socio_id", socioId).eq("modulo", modulo));
    },

    // ----- uscite
    async uscite() {
      const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
      // le annullate spariscono dal giorno dopo l'annullamento
      const rows = ok(await sb.from("uscite").select(USCITA_SELECT).gte("data_ora", oggi.toISOString())
        .or(`annullata.eq.false,annullata_at.gte."${oggi.toISOString()}"`).order("data_ora"));
      return rows.map(normUscita);
    },
    async creaUscita(d) {
      let luogo_id = d.luogo_id;
      if (d.nuovo_luogo) {
        const nome = d.nuovo_luogo.trim();
        const esistente = ok(await sb.from("luoghi").select("id").ilike("nome", nome).maybeSingle());
        luogo_id = esistente ? esistente.id
          : ok(await sb.from("luoghi").insert({ nome, creato_da: me.id }).select("id").single()).id;
      }
      const row = {
        socio_id: me.id, tipo_bici_id: d.tipo_bici_id, luogo_id, data_ora: d.data_ora,
        km: d.km || null, dislivello: d.dislivello || null, andatura: d.andatura || null,
        note: d.note || null, link_percorso: d.link_percorso || null,
      };
      // l'autore conta sempre come partecipante (non serve inserirlo)
      return ok(await sb.from("uscite").insert(row).select("id").single()).id;
    },
    async partecipa(uscitaId, si) {
      if (si) ok(await sb.from("partecipanti").insert({ uscita_id: uscitaId, socio_id: me.id }));
      else ok(await sb.from("partecipanti").delete().eq("uscita_id", uscitaId).eq("socio_id", me.id));
    },
    annullaUscita: async (id) => ok(await sb.from("uscite").update({ annullata: true }).eq("id", id)),

    // ----- avvisi
    avvisi: async () => ok(await sb.from("avvisi").select("*,autore:soci(nome,cognome)").order("created_at", { ascending: false }).limit(50)),
    creaAvviso: async (a) => ok(await sb.from("avvisi").insert({ ...a, autore_id: me.id })),
    eliminaAvviso: async (id) => ok(await sb.from("avvisi").delete().eq("id", id)),

    // ----- sondaggi
    async sondaggi() {
      const [lista, totali] = await Promise.all([
        sb.from("sondaggi").select("*, opzioni:sondaggi_opzioni(*), risposte:sondaggi_risposte(*, socio:soci(nome,cognome))").order("created_at", { ascending: false }).limit(60),
        sb.rpc("totali_sondaggi"),
      ]);
      const tot = ok(totali);
      return ok(lista).map((s) => ({ ...s, opzioni: s.opzioni.sort((a, b) => a.ordine - b.ordine),
        mia: s.risposte.find((r) => r.socio_id === me.id) || null,
        totali: tot.filter((t) => t.sondaggio_id === s.id) }));
    },
    async sondaggiDaVotare() {
      const [l, r] = await Promise.all([sb.from("sondaggi").select("id,chiuso,scadenza"), sb.from("sondaggi_risposte").select("sondaggio_id").eq("socio_id", me.id)]);
      const fatti = new Set(ok(r).map((x) => x.sondaggio_id));
      return ok(l).filter((s) => !s.chiuso && (!s.scadenza || new Date(s.scadenza) > new Date()) && !fatti.has(s.id)).length;
    },
    async salvaSondaggio({ id, opzioni, ...d }) {
      let sid = id;
      if (id) ok(await sb.from("sondaggi").update(d).eq("id", id));
      else sid = ok(await sb.from("sondaggi").insert({ ...d, creato_da: me.id }).select("id").single()).id;
      const tenute = opzioni.filter((o) => o.id).map((o) => o.id);
      if (id) {
        let q = sb.from("sondaggi_opzioni").delete().eq("sondaggio_id", sid);
        if (tenute.length) q = q.not("id", "in", `(${tenute.join(",")})`);
        ok(await q);
      }
      const righe = opzioni.map((o, i) => ({ ...(o.id ? { id: o.id } : {}), sondaggio_id: sid, testo: o.testo, conta: o.conta !== false, ordine: i }));
      const nuove = righe.filter((o) => !o.id), vecchie = righe.filter((o) => o.id);
      if (vecchie.length) ok(await sb.from("sondaggi_opzioni").upsert(vecchie));
      if (nuove.length) ok(await sb.from("sondaggi_opzioni").insert(nuove));
      return sid;
    },
    chiudiSondaggio: async (id, chiuso) => ok(await sb.from("sondaggi").update({ chiuso }).eq("id", id)),
    eliminaSondaggio: async (id) => ok(await sb.from("sondaggi").delete().eq("id", id)),
    vota: async (id, opzioni, quantita, note) => ok(await sb.rpc("vota_sondaggio", { p_sondaggio: id, p_opzioni: opzioni, p_quantita: quantita ?? null, p_note: note ?? null })),
    ritiraVoto: async (id) => ok(await sb.rpc("ritira_voto_sondaggio", { p_sondaggio: id })),

    // ----- convenzioni
    convenzioni: async () => ok(await sb.from("convenzioni").select("*").eq("attiva", true).order("negozio")),
    async salvaConvenzione(c) {
      const { id, ...dati } = c;
      if (id) ok(await sb.from("convenzioni").update(dati).eq("id", id));
      else ok(await sb.from("convenzioni").insert(dati));
    },
    eliminaConvenzione: async (id) => ok(await sb.from("convenzioni").delete().eq("id", id)),

    // ----- divise
    async divise() {
      const rows = ok(await sb.from("capi").select("*,capi_taglie(taglia,disp,ordine)").eq("attivo", true).order("ordine").order("nome"));
      return rows.map(({ capi_taglie, ...c }) => ({
        ...c, prezzo: Number(c.prezzo),
        taglie: (capi_taglie || []).sort((a, b) => a.ordine - b.ordine).map((t) => ({ t: t.taglia, disp: t.disp })),
      }));
    },
    async miePrenotazioni() {
      const rows = ok(await sb.from("prenotazioni").select("*,capo:capi(*)").eq("socio_id", me.id).order("created_at", { ascending: false }).limit(100));
      return rows.map((p) => ({ ...p, capo: { ...p.capo, prezzo: Number(p.capo.prezzo) } }));
    },
    prenota: async (capoId, taglia, qta) => ok(await sb.rpc("prenota_capo", { p_capo: capoId, p_taglia: taglia, p_qta: qta })),
    annullaPrenotazione: async (id) => ok(await sb.rpc("annulla_prenotazione", { p_id: id })),
    async tuttePrenotazioni() {
      const rows = ok(await sb.from("prenotazioni").select("*,capo:capi(*),socio:soci!prenotazioni_socio_id_fkey(nome,cognome)").neq("stato", "annullata").order("created_at", { ascending: false }));
      return rows.map((p) => ({ ...p, capo: { ...p.capo, prezzo: Number(p.capo.prezzo) } }));
    },
    async annullate() {
      const rows = ok(await sb.from("prenotazioni")
        .select("*,capo:capi(*),socio:soci!prenotazioni_socio_id_fkey(nome,cognome),annullatore:soci!prenotazioni_annullata_da_fkey(nome,cognome,ruolo)")
        .eq("stato", "annullata").order("annullata_at", { ascending: false, nullsFirst: false }).limit(200));
      return rows.map((p) => ({ ...p, capo: { ...p.capo, prezzo: Number(p.capo.prezzo) } }));
    },
    eliminaPrenotazione: async (id) => ok(await sb.from("prenotazioni").delete().eq("id", id).eq("stato", "annullata")),
    aggiornaPrenotazione: async (id, patch) => ok(await sb.from("prenotazioni").update(patch).eq("id", id)),
    async salvaCapo({ taglie, id, ...dati }) {
      const capo = id
        ? ok(await sb.from("capi").update(dati).eq("id", id).select("id").single())
        : ok(await sb.from("capi").insert(dati).select("id").single());
      if (taglie) {
        ok(await sb.from("capi_taglie").delete().eq("capo_id", capo.id));
        if (taglie.length) ok(await sb.from("capi_taglie").insert(taglie.map((t, i) => ({ capo_id: capo.id, taglia: t.t, disp: t.disp, ordine: i }))));
      }
      return capo.id;
    },
    async caricaFoto(blob) {
      const nome = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      ok(await sb.storage.from("divise").upload(nome, blob, { contentType: "image/jpeg", upsert: false }));
      return sb.storage.from("divise").getPublicUrl(nome).data.publicUrl;
    },

    // ----- accessi (superadmin)
    registraAccesso: async () => ok(await sb.rpc("registra_accesso")),
    riepilogoAccessi: async () => ok(await sb.rpc("riepilogo_accessi")),
    accessiSocio: async (id) => ok(await sb.from("accessi").select("at,dispositivo").eq("socio_id", id).order("at", { ascending: false }).limit(40)),

    // ----- admin
    async soci() {
      const rows = ok(await sb.from("soci").select("id,nome,cognome,ruolo,attivo,inviti(codice),dispositivi(user_id)").order("cognome"));
      return rows.map((s) => ({ ...s, codice: s.inviti?.codice || null, n_dispositivi: (s.dispositivi || []).length }));
    },
    creaSocio: async (nome, cognome, admin) => ok(await sb.rpc("admin_crea_socio", { p_nome: nome, p_cognome: cognome, p_admin: admin })),
    resetInvito: async (id) => ok(await sb.rpc("admin_reset_invito", { p_socio: id })),
    aggiornaSocio: async (id, patch) => ok(await sb.from("soci").update(patch).eq("id", id)),
    aggiungiLuogo: async (nome) => ok(await sb.from("luoghi").insert({ nome, creato_da: me.id })),
    impostaCoordinateLuogo: async (id, lat, lon) => ok(await sb.rpc("imposta_coordinate_luogo", { p_id: id, p_lat: lat, p_lon: lon })),
    rinominaLuogo: async (id, nome) => ok(await sb.from("luoghi").update({ nome }).eq("id", id)),
    eliminaLuogo: async (id) => ok(await sb.from("luoghi").delete().eq("id", id)),
  };
}
