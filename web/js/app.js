// ===== SBUBBIKERS — logica dell'app ====================================
import { meteoUscita, coordDaTesto, cercaPerNome } from "./meteo.js";
const cfg = window.SBB_CONFIG || {};
const DEMO = !cfg.SUPABASE_URL;
let api;

const $app = document.getElementById("app");
const $sheet = document.getElementById("sheet-root");
const state = {
  tab: "uscite", filtroTipo: null, cercaConv: "", cercaSoci: "",
  tipi: [], luoghi: [], focusUscita: null,
};

// ---------- utilità ---------------------------------------------------
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? h(u) : null);
const iniziali = (p) => ((p?.nome?.[0] || "") + (p?.cognome?.[0] || "")).toUpperCase();
const nomeBreve = (p) => (p ? `${p.nome} ${p.cognome?.[0] || ""}.` : "");
const fmtOra = (d) => new Date(d).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
const chiaveGiorno = (d) => { const x = new Date(d); return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`; };
function etichettaGiorno(d) {
  const x = new Date(d), oggi = new Date(), dom = new Date();
  dom.setDate(oggi.getDate() + 1);
  const data = x.toLocaleDateString("it-IT", { day: "numeric", month: "long" });
  if (chiaveGiorno(x) === chiaveGiorno(oggi)) return ["Oggi", data];
  if (chiaveGiorno(x) === chiaveGiorno(dom)) return ["Domani", data];
  return [x.toLocaleDateString("it-IT", { weekday: "long" }), data];
}
const fmtData = (d) => new Date(d).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
const ANDATURE = { tranquilla: "🐢 Tranquilla", media: "🚲 Media", sostenuta: "🔥 Sostenuta" };

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2600);
}
async function prova(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { toast("⚠️ " + (e.message || e)); throw e; }
}
const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};
const linkInvito = (codice) => `${(cfg.APP_URL || location.origin).replace(/\/$/, "")}/?i=${codice}`;
const isAdmin = () => ["admin", "superadmin"].includes(api.me?.ruolo);
const isSuper = () => api.me?.ruolo === "superadmin";
// moduli che un socio può gestire senza essere admin (gli admin gestiscono tutto)
const MODULI = {
  avvisi: "Avvisi", sondaggi: "Sondaggi", convenzioni: "Convenzioni", divise: "Divise",
  gare: "Calendario gare", iscrizioni: "Iscrizioni alle gare", luoghi: "Luoghi di partenza",
};
const puo = (m) => isAdmin() || (api.me?.permessi || []).includes(m);
const TAG_RUOLO = { admin: '<span class="tag admin">admin</span>', superadmin: '<span class="tag super">superadmin</span>' };
const registraAccesso = () => { try { api.registraAccesso?.().catch(() => {}); } catch {} };

// ---------- avvio -----------------------------------------------------
async function start() {
  const mod = DEMO ? await import("./api-demo.js") : await import("./api-supabase.js");
  api = mod.createApi(cfg);
  const params = new URLSearchParams(location.search);
  const codiceUrl = params.get("i");
  state.focusUscita = params.get("u");
  if (params.get("tab")) state.tab = params.get("tab");

  let me = null;
  try { me = await api.init(); } catch (e) { console.error(e); }
  if (me) registraAccesso();

  // link d'invito aperto su un dispositivo non ancora collegato
  if (!me && codiceUrl) {
    renderLogin(codiceUrl.toUpperCase());
    return;
  }
  if (codiceUrl) history.replaceState(null, "", location.pathname + (state.focusUscita ? `?u=${state.focusUscita}` : ""));
  if (!me) return renderLogin("");
  await caricaBase();
  renderShell();
}

async function caricaBase() {
  [state.tipi, state.luoghi] = await Promise.all([api.tipiBici(), api.luoghi()]);
}

// ---------- accesso con invito -----------------------------------------
function renderLogin(codice) {
  $app.innerHTML = `
    ${DEMO ? `<div class="demo-banner">Modalità demo · codice di prova <b>DEMO2026</b></div>` : ""}
    <section class="login">
      <img class="logo-mark" src="icons/icon2-192.png" alt="">
      <h1>${h(cfg.NOME_SQUADRA || "Sbubbikers")}<br><span>Si pedala.</span></h1>
      <p>${codice ? "Hai ricevuto un invito personale. Tocca <b>Entra</b> per collegare questo dispositivo." : "Inserisci il codice personale che ti ha mandato un admin della squadra."}</p>
      <form id="f-login">
        <div class="field"><input class="input code-input" id="codice" maxlength="12" autocomplete="one-time-code" autocapitalize="characters"
          value="${h(codice)}" placeholder="CODICE" required></div>
        <div class="error" id="err"></div>
        <button class="btn accent block" id="entra">Entra</button>
      </form>
      <p class="hint">Non hai un codice? Chiedilo a un admin. Su iPhone, se installi l'app sulla schermata Home, ti verrà chiesto di nuovo il codice: conservalo.</p>
    </section>`;
  document.getElementById("f-login").onsubmit = async (e) => {
    e.preventDefault();
    const c = document.getElementById("codice").value.trim().toUpperCase();
    const btn = document.getElementById("entra");
    btn.disabled = true; btn.textContent = "Verifico…";
    try {
      const me = await api.riscatta(c);
      if (!me) throw new Error("Accesso non riuscito");
      ls.set("sbb-codice", c);
      registraAccesso();
      history.replaceState(null, "", location.pathname + (state.focusUscita ? `?u=${state.focusUscita}` : ""));
      await caricaBase();
      renderBenvenuto(me, c);
    } catch (err) {
      document.getElementById("err").textContent = err.message;
      btn.disabled = false; btn.textContent = "Entra";
    }
  };
}

function renderBenvenuto(me, codice) {
  $app.innerHTML = `
    <section class="login">
      <img class="logo-mark" src="icons/icon2-192.png" alt="">
      <h1>Ciao<br><span>${h(me.nome)}!</span></h1>
      <p>Questo dispositivo è collegato. Prima di iniziare, salvati il tuo codice: serve se cambi telefono o installi l'app sulla schermata Home.</p>
      <div class="code-box"><span class="meta">IL TUO CODICE</span><strong>${h(codice)}</strong>
        <button class="btn ghost small" id="copia">Copia</button></div>
      <button class="btn accent block" id="vai">Andiamo 🚴</button>
      <button class="link-btn" id="installa">Come installo l'app sul telefono?</button>
    </section>`;
  document.getElementById("copia").onclick = () => navigator.clipboard?.writeText(codice).then(() => toast("Codice copiato"));
  document.getElementById("vai").onclick = renderShell;
  document.getElementById("installa").onclick = sheetInstalla;
}

// ---------- struttura con tab -----------------------------------------
const TABS = [
  { id: "uscite", ico: "🚴", lbl: "Uscite", titolo: "Uscite" },
  { id: "gare", ico: "🏁", lbl: "Gare", titolo: "Gare", serve: "gare" },
  { id: "avvisi", ico: "📣", lbl: "Avvisi", titolo: "Avvisi" },
  { id: "divise", ico: "👕", lbl: "Divise", titolo: "Divise", serve: "divise" },
  { id: "altro", ico: "👤", lbl: "Altro", titolo: "Profilo" },
];
const ALTRO_BASE = [["profilo", "Profilo"], ["sconti", "Convenzioni"]];
let ALTRO = ALTRO_BASE;

function renderShell() {
  // vecchi indirizzi (?tab=profilo / ?tab=convenzioni) finiscono in "Altro"
  if (state.tab === "profilo" || state.tab === "convenzioni") { state.altro = state.tab === "profilo" ? "profilo" : "sconti"; state.tab = "altro"; }
  state.altro = state.altro || "profilo";
  ALTRO = isSuper() ? [...ALTRO_BASE, ["accessi", "Accessi"], ["fonti", "Fonti"]] : ALTRO_BASE;
  if (!ALTRO.some(([k]) => k === state.altro)) state.altro = "profilo";
  const tabs = TABS.filter((x) => !x.serve || typeof api[x.serve] === "function");
  if (!tabs.some((t) => t.id === state.tab)) state.tab = "uscite";
  const t = { ...tabs.find((x) => x.id === state.tab) };
  if (t.id === "altro") t.titolo = ALTRO.find(([k]) => k === state.altro)[1];
  if (t.id === "avvisi" && state.avv === "sondaggi") t.titolo = "Sondaggi";
  $app.innerHTML = `
    ${DEMO ? `<div class="demo-banner">Modalità demo: i dati restano su questo dispositivo · <button id="demo-reset">azzera</button></div>` : ""}
    <header class="topbar" id="topbar">
      <div><span class="brand">${h(cfg.NOME_SQUADRA || "Sbubbikers")}</span><h1>${t.titolo}</h1></div>
      <button class="icon-btn" id="refresh" aria-label="Aggiorna">↻</button>
    </header>
    <main id="main"><div class="spinner"></div></main>
    ${state.tab === "uscite" ? `<button class="fab" id="fab"><span>+</span> Uscita</button>` : ""}
    ${state.tab === "avvisi" && puo(state.avv === "sondaggi" ? "sondaggi" : "avvisi") ? `<button class="fab" id="fab"><span>+</span> ${state.avv === "sondaggi" ? "Sondaggio" : "Avviso"}</button>` : ""}
    ${state.tab === "altro" && state.altro === "sconti" && puo("convenzioni") ? `<button class="fab" id="fab"><span>+</span> Convenzione</button>` : ""}
    ${state.tab === "gare" && puo("gare") ? `<button class="fab" id="fab"><span>+</span> Gara</button>` : ""}
    <nav class="tabbar"><div class="tabbar-inner">
      ${tabs.map((x) => `<button class="tab" data-tab="${x.id}" ${x.id === state.tab ? 'aria-current="page"' : ""}>
        <span class="ico">${x.ico}</span><span class="lbl">${x.lbl}</span></button>`).join("")}
    </div></nav>`;

  $app.querySelectorAll(".tab").forEach((b) => (b.onclick = () => { state.tab = b.dataset.tab; window.scrollTo(0, 0); renderShell(); }));
  document.getElementById("refresh").onclick = () => renderTab();
  const fab = document.getElementById("fab");
  if (fab) fab.onclick = { uscite: sheetNuovaUscita, avvisi: () => (state.avv === "sondaggi" ? sheetSondaggio() : sheetNuovoAvviso()), altro: () => sheetConvenzione(), gare: () => sheetGara() }[state.tab];
  aggiornaBadgeSondaggi();
  const dr = document.getElementById("demo-reset");
  if (dr) dr.onclick = () => { api.reset(); location.reload(); };
  renderTab();
}

window.addEventListener("scroll", () => document.getElementById("topbar")?.classList.toggle("scrolled", scrollY > 4), { passive: true });
document.addEventListener("visibilitychange", () => { if (!document.hidden && api?.me && document.getElementById("main") && !$sheet.innerHTML) renderTab(); });

async function renderTab() {
  const main = document.getElementById("main");
  if (!main) return;
  try {
    await { uscite: tabUscite, gare: tabGare, avvisi: tabAvvisi, divise: tabDivise, altro: tabAltro }[state.tab](main);
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="empty"><div class="big">📡</div><p>${h(e.message || "Errore di caricamento")}</p>
      <button class="btn ghost" onclick="location.reload()">Riprova</button></div>`;
  }
}

// ---------- USCITE -----------------------------------------------------
function cardCompleanni(lista) {
  if (!lista?.length) return "";
  const oggi = lista.filter((c) => c.tra_giorni === 0);
  const quando = (c) => {
    if (c.tra_giorni === 0) return "oggi 🎉";
    if (c.tra_giorni === 1) return "domani";
    const d = new Date(); d.setDate(d.getDate() + c.tra_giorni);
    return d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "numeric" });
  };
  const riassunto = oggi.length ? `oggi ${oggi.map((c) => h(nomeBreve(c))).join(", ")}` : `${lista.length} in settimana`;
  return `<details class="bday" ${state.bdayAperto ? "open" : ""}>
    <summary><span>🎂 Compleanni</span><span class="bday-sum ${oggi.length ? "oggi" : ""}">${riassunto}</span><span class="bday-chev">⌄</span></summary>
    <ul>${lista.map((c) => `<li><span>${h(`${c.nome} ${c.cognome}`)}</span><span class="${c.tra_giorni === 0 ? "oggi" : ""}">${quando(c)}</span></li>`).join("")}</ul>
  </details>`;
}

async function tabUscite(main) {
  const [uscite, compleanni] = await Promise.all([api.uscite(), api.compleanni ? api.compleanni(7).catch(() => []) : []]);
  const lista = uscite.filter((u) => !state.filtroTipo || u.tipo?.id === state.filtroTipo);
  const chips = cardCompleanni(compleanni) + `<div class="chips">
    <button class="chip" data-f="" aria-pressed="${!state.filtroTipo}">Tutte</button>
    ${state.tipi.map((t) => `<button class="chip" data-f="${t.id}" aria-pressed="${state.filtroTipo === t.id}">${h(t.emoji)} ${h(t.nome)}</button>`).join("")}
  </div>`;

  if (!lista.length) {
    main.innerHTML = chips + `<div class="empty"><div class="big">🛣️</div>
      <p><b>Nessuna uscita in programma.</b><br>Proponine una e trova compagnia!</p></div>`;
  } else {
    let html = chips, giorno = null;
    for (const u of lista) {
      const k = chiaveGiorno(u.data_ora);
      if (k !== giorno) {
        if (giorno) html += `</div>`;
        const [g, d] = etichettaGiorno(u.data_ora);
        html += `<div class="day"><h2>${h(g)}</h2><small>${h(d)}</small></div><div class="timeline">`;
        giorno = k;
      }
      html += cardUscita(u);
    }
    main.innerHTML = html + `</div>`;
  }

  main.querySelector("details.bday")?.addEventListener("toggle", (e) => { state.bdayAperto = e.target.open; });
  main.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { state.filtroTipo = b.dataset.f ? Number(b.dataset.f) : null; tabUscite(main); }));
  main.querySelectorAll("[data-join]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    await prova(() => api.partecipa(b.dataset.join, b.dataset.on === "1"), b.dataset.on === "1" ? "Ci sei! 💪" : "Ok, sarà per la prossima");
    tabUscite(main);
  }));
  main.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: "Annullare questa uscita? Lo vedranno tutti i partecipanti.", ok: "Annulla uscita", pericolo: true }))) return;
    await prova(() => api.annullaUscita(b.dataset.cancel), "Uscita annullata");
    tabUscite(main);
  }));
  main.querySelectorAll("[data-share]").forEach((b) => (b.onclick = () => condividiUscita(uscite.find((u) => u.id === b.dataset.share))));
  main.querySelectorAll("[data-espandi]").forEach((card) => (card.onclick = (e) => {
    if (e.target.closest("a, button:not([data-toggle])")) return;
    card.classList.toggle("open");
  }));

  attivaMeteo(main, lista);

  if (state.focusUscita) {
    const el = document.getElementById("u-" + state.focusUscita);
    if (el) { el.classList.add("highlight"); el.scrollIntoView({ block: "center", behavior: "smooth" }); }
    state.focusUscita = null;
  }
}

function cardUscita(u) {
  const me = api.me;
  const mia = u.socio_id === me.id;
  const persone = [u.autore, ...u.partecipanti.filter((p) => p.socio_id !== u.socio_id)];
  const ciSono = mia || u.partecipanti.some((p) => p.socio_id === me.id);
  const passata = new Date(u.data_ora) < new Date();
  const mappa = safeUrl(u.luogo?.link_mappa) || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(u.luogo?.nome || "")}`;
  const percorso = safeUrl(u.link_percorso);
  const stats = [u.km && `${u.km} km`, u.dislivello && `${u.dislivello} m`].filter(Boolean).map(h);
  if (u.andatura) stats.push(`<span title="Andatura ${h(u.andatura)}">${ANDATURE[u.andatura].split(" ")[0]}</span>`);
  const testoPersone = persone.length === 1 ? `${h(nomeBreve(u.autore))} cerca compagnia`
    : `${persone.length} · ${persone.slice(0, 3).map((p) => h(p.nome)).join(", ")}${persone.length > 3 ? "…" : ""}`;

  let azione = "";
  if (u.annullata) azione = `<span class="badge-cancel">Annullata</span>`;
  else if (mia) azione = `<button class="btn danger small" data-cancel="${u.id}">Annulla</button>`;
  else if (!passata) azione = ciSono
    ? `<button class="btn going small" data-join="${u.id}" data-on="0">✓ Ci sono</button>`
    : `<button class="btn accent small" data-join="${u.id}" data-on="1">Partecipo</button>`;
  const extra = true; // dettagli sempre disponibili al tocco (andatura, percorso, condividi)

  return `<article class="ride ${mia ? "mine" : ""} ${u.annullata ? "cancelled" : ""}" id="u-${u.id}" data-espandi>
    <div class="r1">
      <span class="ride-time">${fmtOra(u.data_ora)}</span>
      <span class="ride-type">${h(u.tipo?.emoji)} ${h(u.tipo?.nome)}</span>
      ${stats.length ? `<span class="r-stats">${stats.join(" · ")}</span>` : ""}
    </div>
    <div class="r2"><span class="r-luogo">📍 <a href="${mappa}" target="_blank" rel="noopener">${h(u.luogo?.nome)}</a></span>${meteoOk(u) ? `<span class="wx wait" data-wx="${u.id}"></span>` : ""}</div>
    ${u.note ? `<p class="r-note">${h(u.note)}</p>` : ""}
    ${extra ? `<div class="r-extra">
      ${meteoOk(u) ? `<div class="wx-det" data-wxd="${u.id}"></div>` : ""}
      ${u.andatura ? `<span>${ANDATURE[u.andatura]}</span>` : ""}
      ${percorso ? `<a href="${percorso}" target="_blank" rel="noopener">🗺️ Percorso</a>` : ""}
      <button class="link-btn" data-share="${u.id}">↗ Condividi</button>
      ${isAdmin() && !mia && !u.annullata ? `<button class="link-btn" data-cancel="${u.id}">Annulla (admin)</button>` : ""}
    </div>` : ""}
    <div class="r3">
      <div class="people">
        ${persone.slice(0, 4).map((p) => `<span class="avatar" title="${h(p.nome)} ${h(p.cognome)}">${h(iniziali(p))}</span>`).join("")}
        <span class="people-txt">${testoPersone}</span>
      </div>
      <div class="r-act">
        <button class="mini-ico" data-toggle aria-label="Dettagli">⌄</button>
        ${azione}
      </div>
    </div>
  </article>`;
}

// ---------- meteo sulle uscite ------------------------------------------
const meteoOk = (u) => !u.annullata && new Date(u.data_ora).getTime() > Date.now() - 2 * 36e5;
const oraBreve = (t) => new Date(t * 1000).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });

function attivaMeteo(main, uscite) {
  for (const u of uscite) {
    const chip = main.querySelector(`[data-wx="${u.id}"]`);
    if (!chip) continue;
    const det = main.querySelector(`[data-wxd="${u.id}"]`);
    meteoUscita(u, api).then((m) => {
      if (!m) { chip.remove(); det?.remove(); return; }
      chip.classList.remove("wait");
      if (m.fuori) {
        chip.classList.add("off");
        chip.textContent = `meteo dal ${m.da.toLocaleDateString("it-IT", { day: "numeric", month: "short" })}`;
        det?.remove();
        return;
      }
      chip.classList.toggle("rain", m.pioggia);
      const temp = m.tMax - m.tMin >= 2 ? `${m.tMin}–${m.tMax}°` : `${m.tMax}°`;
      chip.textContent = `${m.icona} ${temp} · 💧${m.probMax}%`;
      chip.title = `${m.descr}, pioggia fino al ${m.probMax}%, vento ${m.vento.kmh} km/h da ${m.vento.da}`;
      if (!det) return;
      const passo = Math.max(1, Math.ceil(m.ore.length / 5));
      const ore = m.ore.filter((_, i) => i % passo === 0);
      det.innerHTML = `<div class="wx-ore">${ore.map((o) => `<span><small>${oraBreve(o.t)}</small>${m.oraIcona(o)} <b>${Math.round(o.temp)}°</b></span>`).join("")}</div>
        <div class="wx-txt">${m.piove ? `🌧️ Pioggia probabile dalle ${oraBreve(m.piove.t)} (fino al ${m.probMax}%)` : `💧 Pioggia improbabile (max ${m.probMax}%)`}
          · 💨 vento fino a ${m.vento.kmh} km/h da ${m.vento.da}</div>
        <div class="wx-src">${m.approx ? "Posizione del luogo non trovata: previsione su Rimini · " : ""}Previsione <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a></div>`;
    }).catch(() => { chip.remove(); det?.remove(); });
  }
}

function condividiUscita(u) {
  const [g, d] = etichettaGiorno(u.data_ora);
  const testo = `${u.tipo?.emoji} ${u.tipo?.nome} – ${g} ${d} ore ${fmtOra(u.data_ora)}\n📍 ${u.luogo?.nome}` +
    (u.km ? `\n📏 ${u.km} km` : "") + (u.dislivello ? ` · ⛰️ ${u.dislivello} m` : "");
  const url = `${(cfg.APP_URL || location.origin).replace(/\/$/, "")}/?u=${u.id}`;
  condividiTesto(`${testo}\n${url}`);
}

function prossimoGiorno() {
  const d = new Date(); d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function sheetNuovaUscita() {
  const sel = { tipo: null, andatura: null };
  openSheet("Nuova uscita", `
    <form id="f-uscita">
      <div class="field"><span class="lbl">Che bici?</span>
        <div class="choice" id="c-tipo">${state.tipi.map((t) => `<button type="button" class="chip" data-v="${t.id}" aria-pressed="false">${h(t.emoji)} ${h(t.nome)}</button>`).join("")}</div>
      </div>
      <div class="field"><label for="luogo">Partenza</label>
        <select class="input" id="luogo" required>
          <option value="">Scegli il luogo…</option>
          ${state.luoghi.map((l) => `<option value="${l.id}">${h(l.nome)}</option>`).join("")}
          <option value="__nuovo">➕ Un altro luogo…</option>
        </select>
        <input class="input" id="nuovo-luogo" placeholder="Nome del nuovo luogo di partenza" style="display:none;margin-top:8px" maxlength="80">
      </div>
      <div class="grid2">
        <div class="field"><label for="data">Giorno</label><input class="input" type="date" id="data" required value="${prossimoGiorno()}"></div>
        <div class="field"><label for="ora">Ora</label><input class="input" type="time" id="ora" required value="08:30" step="300"></div>
      </div>
      <details class="more" open><summary>Dettagli facoltativi</summary>
        <div class="grid2" style="margin-top:10px">
          <div class="field"><label for="km">Km stimati <span class="opt">(facolt.)</span></label><input class="input" type="number" id="km" min="1" max="1000" inputmode="numeric"></div>
          <div class="field"><label for="disl">Dislivello m <span class="opt">(facolt.)</span></label><input class="input" type="number" id="disl" min="0" max="10000" step="50" inputmode="numeric"></div>
        </div>
        <div class="field"><span class="lbl">Andatura <span class="opt">(facolt.)</span></span>
          <div class="choice" id="c-and">${Object.entries(ANDATURE).map(([k, v]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="false">${v}</button>`).join("")}</div>
        </div>
        <div class="field"><label for="link">Link percorso <span class="opt">(Komoot, Strava…)</span></label><input class="input" type="url" id="link" placeholder="https://"></div>
        <div class="field"><label for="note">Note <span class="opt">(facolt.)</span></label><textarea class="input" id="note" rows="3" maxlength="500" placeholder="Giro, soste, cosa portare…"></textarea></div>
      </details>
      <div class="error" id="err"></div>
      <button class="btn accent block" id="pubblica">Pubblica uscita</button>
      ${cfg.TELEGRAM_CHANNEL_URL ? `<p class="hint" style="text-align:center">Verrà pubblicata anche sul canale Telegram della squadra.</p>` : ""}
    </form>`, (root) => {
    const sceltaSingola = (id, key, toggle) => root.querySelectorAll(`#${id} .chip`).forEach((b) => (b.onclick = () => {
      const v = b.dataset.v;
      sel[key] = toggle && sel[key] === v ? null : v;
      root.querySelectorAll(`#${id} .chip`).forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === sel[key]));
    }));
    sceltaSingola("c-tipo", "tipo", false);
    sceltaSingola("c-and", "andatura", true);
    const luogo = root.querySelector("#luogo"), nuovo = root.querySelector("#nuovo-luogo");
    luogo.onchange = () => { const n = luogo.value === "__nuovo"; nuovo.style.display = n ? "block" : "none"; nuovo.required = n; if (n) nuovo.focus(); };

    root.querySelector("#f-uscita").onsubmit = async (e) => {
      e.preventDefault();
      const err = root.querySelector("#err");
      if (!sel.tipo) return (err.textContent = "Scegli il tipo di bici");
      const dataOra = new Date(`${root.querySelector("#data").value}T${root.querySelector("#ora").value}`);
      if (isNaN(dataOra) || dataOra < new Date()) return (err.textContent = "Data e ora devono essere nel futuro");
      const num = (id) => { const v = root.querySelector(id).value; return v ? Number(v) : null; };
      const link = root.querySelector("#link").value.trim();
      if (link && !/^https?:\/\//i.test(link)) return (err.textContent = "Il link deve iniziare con https://");
      const btn = root.querySelector("#pubblica"); btn.disabled = true;
      try {
        const id = await prova(() => api.creaUscita({
          tipo_bici_id: Number(sel.tipo),
          luogo_id: luogo.value === "__nuovo" ? null : Number(luogo.value),
          nuovo_luogo: luogo.value === "__nuovo" ? nuovo.value : null,
          data_ora: dataOra.toISOString(), km: num("#km"), dislivello: num("#disl"),
          andatura: sel.andatura, link_percorso: link, note: root.querySelector("#note").value.trim(),
        }), "Uscita pubblicata! 🚴");
        if (luogo.value === "__nuovo") state.luoghi = await api.luoghi();
        state.focusUscita = id; state.filtroTipo = null;
        closeSheet(); renderTab();
      } catch { btn.disabled = false; }
    };
  });
}

// ---------- AVVISI -----------------------------------------------------
async function aggiornaBadgeSondaggi() {
  try {
    const n = await api.sondaggiDaVotare();
    const ico = document.querySelector('.tab[data-tab="avvisi"] .ico');
    if (!ico) return;
    ico.querySelector(".tab-dot")?.remove();
    if (n) ico.insertAdjacentHTML("beforeend", `<span class="tab-dot">${n}</span>`);
    const sb = document.querySelector('[data-avv="sondaggi"] .seg-n');
    if (sb) sb.textContent = n ? ` · ${n}` : "";
  } catch { /* migrazione non ancora applicata o offline */ }
}

async function tabAvvisi(main) {
  state.avv ??= "avvisi";
  main.innerHTML = `<div class="seg" style="margin-bottom:8px">
      <button data-avv="avvisi" aria-pressed="${state.avv === "avvisi"}">📣 Avvisi</button>
      <button data-avv="sondaggi" aria-pressed="${state.avv === "sondaggi"}">🗳️ Sondaggi<span class="seg-n"></span></button>
    </div><div id="avv-body"><div class="spinner"></div></div>`;
  main.querySelectorAll("[data-avv]").forEach((b) => (b.onclick = () => { if (state.avv !== b.dataset.avv) { state.avv = b.dataset.avv; renderShell(); } }));
  aggiornaBadgeSondaggi();
  const body = main.querySelector("#avv-body");
  if (state.avv === "sondaggi") return tabSondaggi(body);
  const avvisi = await api.avvisi();
  body.innerHTML = avvisi.length ? avvisi.map((a) => `
    <article class="card">
      <div class="notice-date">${fmtData(a.created_at)}</div>
      <h3>${h(a.titolo)}</h3>
      <p class="note" style="margin-top:4px">${h(a.testo)}</p>
      <div class="meta">${a.autore ? "— " + h(a.autore.nome) + " " + h(a.autore.cognome) : ""}</div>
      ${puo("avvisi") ? `<div class="row-actions"><button class="link-btn" data-del="${a.id}">Elimina</button></div>` : ""}
    </article>`).join("")
    : `<div class="empty"><div class="big">📭</div><p>Nessun avviso, tutto tranquillo.</p></div>`;
  body.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: cfg.TELEGRAM_CHANNEL_URL ? "Eliminare l'avviso? Il bot prova a toglierlo anche da Telegram (possibile entro 48 ore)." : "Eliminare l'avviso?", ok: "Elimina", pericolo: true }))) return;
    await prova(() => api.eliminaAvviso(b.dataset.del), "Avviso eliminato"); renderTab();
  }));
}

// ---------- SONDAGGI ---------------------------------------------------
const VISIBILITA = {
  pubblico: "Tutti vedono chi ha risposto",
  admin: "Nomi visibili solo agli admin",
  segreto: "Voto segreto: solo i totali",
};
const sondChiuso = (s) => s.chiuso || (s.scadenza && new Date(s.scadenza) < new Date());
const nomeCompleto = (x) => (x ? `${x.cognome} ${x.nome}` : "?");

async function tabSondaggi(body) {
  const lista = await api.sondaggi();
  state.sondBozza ??= {};
  const aperti = lista.filter((s) => !sondChiuso(s)).sort((a, b) => (a.scadenza || "9").localeCompare(b.scadenza || "9"));
  const chiusi = lista.filter(sondChiuso);
  body.innerHTML = !lista.length
    ? `<div class="empty"><div class="big">🗳️</div><p>Nessun sondaggio per ora.${puo("sondaggi") ? "<br>Creane uno con <b>+ Sondaggio</b>: cene, viaggi, scelte, votazioni." : ""}</p></div>`
    : aperti.map(cardSondaggio).join("") +
      (chiusi.length ? `<details class="chiusi"><summary>Sondaggi chiusi · ${chiusi.length}</summary>${chiusi.map(cardSondaggio).join("")}</details>` : "");
  attivaSondaggi(body, lista);
}

function cardSondaggio(s) {
  const chiuso = sondChiuso(s);
  const b = state.sondBozza[s.id] || { opzioni: s.mia?.opzioni || [], quantita: s.mia?.quantita ?? 1, note: s.mia?.note || "" };
  state.sondBozza[s.id] = b;
  const votanti = s.totali[0]?.votanti || 0;
  const voti = (o) => s.totali.find((t) => t.opzione_id === o.id)?.voti || 0;
  const maxV = Math.max(1, ...s.opzioni.map(voti));
  const persone = s.chiede_quantita ? s.totali.filter((t) => s.opzioni.find((o) => o.id === t.opzione_id)?.conta).reduce((a, t) => a + t.quantita, 0) : 0;
  const nomi = s.visibilita !== "segreto" && (s.visibilita === "pubblico" || puo("sondaggi"));
  const quando = chiuso ? "Chiuso" : s.scadenza ? `chiude ${new Date(s.scadenza).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "aperto";
  const modificata = s.mia && (JSON.stringify([...b.opzioni].sort()) !== JSON.stringify([...s.mia.opzioni].sort()) || (s.chiede_quantita && b.quantita !== s.mia.quantita) || (s.chiede_note && (b.note || "") !== (s.mia.note || "")));
  return `<article class="card poll ${chiuso ? "closed" : ""}" id="p-${s.id}">
    <div class="notice-date">${s.tipo === "adesione" ? "Adesioni" : "Sondaggio"} · ${quando}${s.visibilita === "segreto" ? " · 🔒 segreto" : ""}</div>
    <h3>${h(s.titolo)}</h3>
    ${s.descrizione ? `<p class="note">${h(s.descrizione)}</p>` : ""}
    ${s.multipla && !chiuso ? `<div class="meta">Puoi scegliere più risposte</div>` : ""}
    <div class="popts">${s.opzioni.map((o) => {
      const sel = b.opzioni.includes(o.id), n = voti(o);
      return `<button class="popt" data-p="${s.id}" data-o="${o.id}" aria-pressed="${sel}" ${chiuso ? "disabled" : ""}>
        <span class="popt-bar" style="width:${Math.round((n / maxV) * 100)}%"></span>
        <span class="popt-box">${sel ? "✓" : ""}</span><span class="popt-t">${h(o.testo)}</span><span class="popt-n">${n || ""}</span></button>`;
    }).join("")}</div>
    ${!chiuso && s.chiede_quantita ? `<div class="pq"><span>${h(s.etichetta_quantita || "Quante persone?")}</span>
      <div class="stepper"><button data-pq="${s.id}" data-d="-1" aria-label="Meno">−</button><b>${b.quantita}</b><button data-pq="${s.id}" data-d="1" aria-label="Più">+</button></div></div>` : ""}
    ${!chiuso && s.chiede_note ? `<input class="input pn" data-pn="${s.id}" maxlength="300" placeholder="${h(s.etichetta_note || "Note")}" value="${h(b.note)}">` : ""}
    ${!chiuso ? `<div class="pact">
      ${s.mia && !modificata ? `<span class="pok">✓ Hai risposto</span><button class="link-btn" data-pr="${s.id}">Ritira</button>`
        : `<button class="btn accent" data-pv="${s.id}" ${b.opzioni.length ? "" : "disabled"}>${s.mia ? "Aggiorna risposta" : "Invia risposta"}</button>${s.mia ? `<button class="link-btn" data-pa="${s.id}">Annulla modifiche</button>` : ""}`}
    </div>` : s.mia ? `<div class="meta">La tua risposta: ${h(s.opzioni.filter((o) => s.mia.opzioni.includes(o.id)).map((o) => o.testo).join(", "))}${s.mia.quantita != null ? ` · ${s.mia.quantita}` : ""}</div>` : ""}
    <div class="ptot">${votanti} ${votanti === 1 ? "risposta" : "risposte"}${s.chiede_quantita ? ` · <b>${persone} ${persone === 1 ? "persona" : "persone"}</b>` : ""}</div>
    ${nomi && s.risposte.length ? `<details class="pnomi"><summary>Chi ha risposto</summary>${s.opzioni.map((o) => {
      const rr = s.risposte.filter((r) => r.opzioni.includes(o.id)).sort((x, y) => nomeCompleto(x.socio).localeCompare(nomeCompleto(y.socio)));
      return rr.length ? `<div class="pgr"><b>${h(o.testo)}</b> · ${rr.length}<ul>${rr.map((r) => `<li>${h(nomeCompleto(r.socio))}${r.quantita != null && s.chiede_quantita ? ` <span class="pqn">×${r.quantita}</span>` : ""}${r.note ? ` <i>— ${h(r.note)}</i>` : ""}</li>`).join("")}</ul></div>` : "";
    }).join("")}</details>` : ""}
    ${puo("sondaggi") ? `<div class="padm">
      <button class="btn ghost small" data-pcsv="${s.id}">⤓ Excel</button>
      <button class="btn ghost small" data-pcopy="${s.id}">Copia elenco</button>
      <button class="btn ghost small" data-pch="${s.id}">${s.chiuso ? "Riapri" : "Chiudi"}</button>
      <button class="btn ghost small" data-pmod="${s.id}">Modifica</button>
      <button class="btn danger small" data-pdel="${s.id}" aria-label="Elimina">✕</button>
    </div>` : ""}
  </article>`;
}

function attivaSondaggi(body, lista) {
  const trova = (id) => lista.find((s) => s.id === id);
  const ridisegna = (id) => { const el = body.querySelector(`#p-${CSS.escape(id)}`); if (el) { el.outerHTML = cardSondaggio(trova(id)); attivaSondaggi(body, lista); } };
  const on = (sel, fn) => body.querySelectorAll(sel).forEach((el) => { if (!el.dataset.on) { el.dataset.on = 1; fn(el); } });
  on("[data-o]", (el) => (el.onclick = () => {
    const s = trova(el.dataset.p), b = state.sondBozza[s.id], o = el.dataset.o;
    b.opzioni = s.multipla ? (b.opzioni.includes(o) ? b.opzioni.filter((x) => x !== o) : [...b.opzioni, o]) : (b.opzioni[0] === o && !s.mia ? [] : [o]);
    ridisegna(s.id);
  }));
  on("[data-pq]", (el) => (el.onclick = () => {
    const b = state.sondBozza[el.dataset.pq];
    b.quantita = Math.min(99, Math.max(0, b.quantita + Number(el.dataset.d))); ridisegna(el.dataset.pq);
  }));
  on("[data-pn]", (el) => (el.oninput = () => {
    // aggiorna solo i pulsanti, senza ridisegnare la scheda (il campo resta attivo)
    const id = el.dataset.pn; state.sondBozza[id].note = el.value;
    const card = body.querySelector(`#p-${CSS.escape(id)}`), t = document.createElement("div");
    t.innerHTML = cardSondaggio(trova(id));
    const nuova = t.querySelector(".pact"), vecchia = card?.querySelector(".pact");
    if (nuova && vecchia && nuova.innerHTML !== vecchia.innerHTML) { vecchia.replaceWith(nuova); attivaSondaggi(body, lista); }
  }));
  on("[data-pv]", (el) => (el.onclick = async () => {
    const s = trova(el.dataset.pv), b = state.sondBozza[s.id];
    el.disabled = true;
    try {
      await prova(() => api.vota(s.id, b.opzioni, s.chiede_quantita ? b.quantita : null, s.chiede_note ? b.note : null), s.mia ? "Risposta aggiornata" : "Risposta inviata 👍");
      delete state.sondBozza[s.id]; renderTab(); aggiornaBadgeSondaggi();
    } catch { el.disabled = false; }
  }));
  on("[data-pa]", (el) => (el.onclick = () => { delete state.sondBozza[el.dataset.pa]; ridisegna(el.dataset.pa); }));
  on("[data-pr]", (el) => (el.onclick = async () => {
    if (!(await dialogo({ testo: "Ritirare la tua risposta?", ok: "Ritira", pericolo: true }))) return;
    await prova(() => api.ritiraVoto(el.dataset.pr), "Risposta ritirata");
    delete state.sondBozza[el.dataset.pr]; renderTab(); aggiornaBadgeSondaggi();
  }));
  on("[data-pch]", (el) => (el.onclick = async () => {
    const s = trova(el.dataset.pch);
    await prova(() => api.chiudiSondaggio(s.id, !s.chiuso), s.chiuso ? "Sondaggio riaperto" : "Sondaggio chiuso"); renderTab(); aggiornaBadgeSondaggi();
  }));
  on("[data-pmod]", (el) => (el.onclick = () => sheetSondaggio(trova(el.dataset.pmod))));
  on("[data-pdel]", (el) => (el.onclick = async () => {
    const s = trova(el.dataset.pdel);
    if (!(await dialogo({ testo: `Eliminare "${s.titolo}" con tutte le risposte? Prima puoi scaricare i risultati con ⤓ Excel.`, ok: "Elimina", pericolo: true }))) return;
    await prova(() => api.eliminaSondaggio(s.id), "Sondaggio eliminato"); renderTab(); aggiornaBadgeSondaggi();
  }));
  on("[data-pcsv]", (el) => (el.onclick = () => esportaSondaggio(trova(el.dataset.pcsv), "csv")));
  on("[data-pcopy]", (el) => (el.onclick = () => esportaSondaggio(trova(el.dataset.pcopy), "testo")));
}

async function esportaSondaggio(s, formato) {
  const nomi = s.visibilita !== "segreto";
  const soci = nomi ? await api.soci().catch(() => []) : [];
  const voti = (o) => s.totali.find((t) => t.opzione_id === o.id) || { voti: 0, quantita: 0 };
  const persone = s.totali.filter((t) => s.opzioni.find((o) => o.id === t.opzione_id)?.conta).reduce((a, t) => a + t.quantita, 0);
  const hanno = new Set(s.risposte.map((r) => r.socio_id));
  const mancano = soci.filter((x) => x.attivo !== false && !hanno.has(x.id)).sort((a, b) => nomeCompleto(a).localeCompare(nomeCompleto(b)));
  const testoOpz = (r) => s.opzioni.filter((o) => r.opzioni.includes(o.id)).map((o) => o.testo).join(", ");
  const righe = [...s.risposte].sort((a, b) => {
    const ia = s.opzioni.findIndex((o) => a.opzioni.includes(o.id)), ib = s.opzioni.findIndex((o) => b.opzioni.includes(o.id));
    return ia - ib || nomeCompleto(a.socio).localeCompare(nomeCompleto(b.socio));
  });
  if (formato === "testo") {
    let t = `🗳️ ${s.titolo}\n`;
    for (const o of s.opzioni) {
      const v = voti(o), rr = righe.filter((r) => r.opzioni.includes(o.id));
      t += `\n*${o.testo}* (${v.voti}${s.chiede_quantita && o.conta ? ` · ${v.quantita} persone` : ""})\n`;
      if (nomi) t += rr.map((r) => `- ${nomeCompleto(r.socio)}${s.chiede_quantita && r.quantita != null ? ` (${r.quantita})` : ""}${r.note ? ` — ${r.note}` : ""}`).join("\n") + (rr.length ? "\n" : "");
    }
    if (s.chiede_quantita) t += `\nTotale persone: ${persone}\n`;
    if (nomi && mancano.length) t += `\nNon hanno ancora risposto (${mancano.length}): ${mancano.map(nomeCompleto).join(", ")}\n`;
    return condividiTesto(t.trim(), s.titolo);
  }
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const col = ["Cognome", "Nome", "Risposta", ...(s.chiede_quantita ? [s.etichetta_quantita || "Quantità"] : []), ...(s.chiede_note ? [s.etichetta_note || "Note"] : []), "Data risposta"];
  const out = [[s.titolo], [`Esportato il ${new Date().toLocaleString("it-IT")}`], []];
  if (nomi) {
    out.push(col);
    for (const r of righe) out.push([r.socio?.cognome, r.socio?.nome, testoOpz(r), ...(s.chiede_quantita ? [r.quantita ?? ""] : []), ...(s.chiede_note ? [r.note || ""] : []),
      new Date(r.updated_at).toLocaleString("it-IT")]);
    out.push([]);
  }
  out.push(["Riepilogo"], ["Risposta", "Voti", ...(s.chiede_quantita ? ["Persone"] : [])]);
  for (const o of s.opzioni) { const v = voti(o); out.push([o.testo, v.voti, ...(s.chiede_quantita ? [o.conta ? v.quantita : ""] : [])]); }
  out.push(["Totale risposte", s.totali[0]?.votanti || 0, ...(s.chiede_quantita ? [persone] : [])]);
  if (nomi && mancano.length) { out.push([], [`Non hanno risposto (${mancano.length})`]); for (const m of mancano) out.push([m.cognome, m.nome]); }
  const csv = "\ufeff" + out.map((r) => r.map(q).join(";")).join("\r\n");
  const nome = `${s.titolo.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "").slice(0, 40) || "sondaggio"}.csv`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const file = new File([blob], nome, { type: "text/csv" });
  if (navigator.canShare?.({ files: [file] }) && /iphone|ipad|android/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: s.titolo }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast("File scaricato: si apre con Excel");
}

function sheetSondaggio(s = null) {
  const nuovo = !s;
  const ADES = { opzioni: [{ testo: "Ci sono", conta: true }, { testo: "Forse", conta: false }, { testo: "Non vengo", conta: false }],
    chiede_quantita: true, etichetta_quantita: "Quante persone (te compreso)?", chiede_note: true, etichetta_note: "Note (allergie, menù…)" };
  const d = s ? { ...s, opzioni: s.opzioni.map((o) => ({ ...o })) } : { tipo: "adesione", multipla: false, visibilita: "pubblico", ...structuredClone(ADES) };
  const votiOpz = (id) => s?.totali.find((t) => t.opzione_id === id)?.voti || 0;
  const scad = d.scadenza ? new Date(new Date(d.scadenza).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : "";
  openSheet(nuovo ? "Nuovo sondaggio" : "Modifica sondaggio", `
    <form id="f-son">
      ${nuovo ? `<div class="field"><span class="lbl">Tipo</span><div class="choice" id="so-tipo">
        <button type="button" class="chip" data-v="adesione" aria-pressed="true">🙋 Adesione (cena, viaggio…)</button>
        <button type="button" class="chip" data-v="scelta" aria-pressed="false">🗳️ Scelta / votazione</button></div></div>` : ""}
      <div class="field"><label for="so-tit">Domanda / titolo</label><input class="input" id="so-tit" required maxlength="120" value="${h(d.titolo)}" placeholder="Cena sociale di Natale"></div>
      <div class="field"><label for="so-desc">Dettagli <span class="opt">(facolt.)</span></label><textarea class="input" id="so-desc" rows="3" maxlength="2000" placeholder="Dove, quando, quanto costa…">${h(d.descrizione)}</textarea></div>
      <div class="field"><span class="lbl">Risposte possibili</span><div id="so-opz"></div>
        <button type="button" class="link-btn" id="so-add">+ Aggiungi risposta</button></div>
      <label class="check" id="so-multi-w"><input type="checkbox" id="so-multi" ${d.multipla ? "checked" : ""}> Si possono scegliere più risposte</label>
      <label class="check"><input type="checkbox" id="so-q" ${d.chiede_quantita ? "checked" : ""}> Chiedi un numero (es. quante persone)</label>
      <input class="input so-sub" id="so-ql" maxlength="80" value="${h(d.etichetta_quantita || "Quante persone (te compreso)?")}">
      <label class="check"><input type="checkbox" id="so-n" ${d.chiede_note ? "checked" : ""}> Chiedi una nota (es. allergie, menù)</label>
      <input class="input so-sub" id="so-nl" maxlength="80" value="${h(d.etichetta_note || "Note (allergie, menù…)")}">
      <div class="grid2" style="margin-top:12px">
        <div class="field"><label for="so-scad">Scadenza <span class="opt">(facolt.)</span></label><input class="input" type="datetime-local" id="so-scad" value="${scad}"></div>
        <div class="field"><label for="so-vis">Chi vede i nomi</label><select class="input" id="so-vis">${Object.entries(VISIBILITA).map(([k, l]) => `<option value="${k}" ${d.visibilita === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      </div>
      <div class="error" id="err"></div>
      <button class="btn accent block" id="so-save">${nuovo ? "Pubblica sondaggio" : "Salva modifiche"}</button>
    </form>`, (root) => {
    const $ = (q) => root.querySelector(q);
    const leggi = () => { root.querySelectorAll("[data-oi]").forEach((i) => (d.opzioni[i.dataset.oi].testo = i.value)); };
    const drawOpz = () => {
      $("#so-opz").innerHTML = d.opzioni.map((o, i) => `<div class="so-row"><input class="input" data-oi="${i}" maxlength="120" value="${h(o.testo)}" placeholder="Risposta ${i + 1}">
        ${d.opzioni.length > 2 ? `<button type="button" class="icon-btn" data-ox="${i}" aria-label="Togli">✕</button>` : ""}</div>`).join("");
      root.querySelectorAll("[data-ox]").forEach((b) => (b.onclick = async () => {
        leggi(); const o = d.opzioni[b.dataset.ox];
        if (o.id && votiOpz(o.id) && !(await dialogo({ testo: `"${o.testo}" ha già ${votiOpz(o.id)} voti: togliendola quei voti non contano più. Procedere?`, ok: "Togli", pericolo: true }))) return;
        d.opzioni.splice(b.dataset.ox, 1); drawOpz();
      }));
    };
    const sync = () => {
      $("#so-multi-w").style.display = d.tipo === "scelta" ? "" : "none";
      $("#so-ql").style.display = $("#so-q").checked ? "" : "none";
      $("#so-nl").style.display = $("#so-n").checked ? "" : "none";
    };
    drawOpz(); sync();
    $("#so-q").onchange = sync; $("#so-n").onchange = sync;
    $("#so-add").onclick = () => { leggi(); if (d.opzioni.length < 20) d.opzioni.push({ testo: "", conta: true }); drawOpz(); root.querySelector(`[data-oi="${d.opzioni.length - 1}"]`)?.focus(); };
    root.querySelectorAll("#so-tipo .chip").forEach((b) => (b.onclick = () => {
      d.tipo = b.dataset.v;
      root.querySelectorAll("#so-tipo .chip").forEach((x) => x.setAttribute("aria-pressed", x === b));
      const p = d.tipo === "adesione" ? structuredClone(ADES) : { opzioni: [{ testo: "", conta: true }, { testo: "", conta: true }], chiede_quantita: false, chiede_note: false };
      d.opzioni = p.opzioni; $("#so-q").checked = p.chiede_quantita; $("#so-n").checked = p.chiede_note;
      drawOpz(); sync();
    }));
    $("#f-son").onsubmit = async (e) => {
      e.preventDefault(); leggi();
      const opzioni = d.opzioni.map((o) => ({ ...o, testo: o.testo.trim() })).filter((o) => o.testo);
      if (opzioni.length < 2) return ($("#err").textContent = "Servono almeno due risposte possibili");
      const v = $("#so-scad").value;
      $("#so-save").disabled = true;
      try {
        await prova(() => api.salvaSondaggio({
          ...(s ? { id: s.id } : {}), titolo: $("#so-tit").value.trim(), descrizione: $("#so-desc").value.trim() || null,
          tipo: d.tipo, multipla: d.tipo === "scelta" && $("#so-multi").checked,
          chiede_quantita: $("#so-q").checked, etichetta_quantita: $("#so-ql").value.trim() || null,
          chiede_note: $("#so-n").checked, etichetta_note: $("#so-nl").value.trim() || null,
          visibilita: $("#so-vis").value, scadenza: v ? new Date(v).toISOString() : null,
          opzioni: opzioni.map((o) => ({ id: o.id, testo: o.testo, conta: o.conta !== false })),
        }), nuovo ? "Sondaggio pubblicato 🗳️" : "Sondaggio aggiornato");
        closeSheet(); renderTab(); aggiornaBadgeSondaggi();
      } catch { $("#so-save").disabled = false; }
    };
  });
}

function sheetNuovoAvviso() {
  openSheet("Nuovo avviso", `
    <form id="f-avv">
      <div class="field"><label for="tit">Titolo</label><input class="input" id="tit" required maxlength="120"></div>
      <div class="field"><label for="txt">Testo</label><textarea class="input" id="txt" rows="6" required maxlength="3000"></textarea></div>
      ${cfg.TELEGRAM_CHANNEL_URL ? `<div class="field"><label class="check"><input type="checkbox" id="tg" checked> Pubblica anche sul canale Telegram</label></div>` : ""}
      <div class="error" id="err"></div>
      <button class="btn accent block">Pubblica avviso</button>
    </form>`, (root) => {
    root.querySelector("#f-avv").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await prova(() => api.creaAvviso({
          titolo: root.querySelector("#tit").value.trim(), testo: root.querySelector("#txt").value.trim(),
          pubblica_telegram: root.querySelector("#tg")?.checked ?? false,
        }), "Avviso pubblicato 📣");
        closeSheet(); renderTab();
      } catch {}
    };
  });
}

// ---------- CONVENZIONI -----------------------------------------------
async function tabConvenzioni(main) {
  const conv = await api.convenzioni();
  const draw = () => {
    const q = state.cercaConv.toLowerCase();
    const lista = conv.filter((c) => !q || `${c.negozio} ${c.categoria} ${c.descrizione}`.toLowerCase().includes(q));
    main.querySelector("#conv-list").innerHTML = lista.length ? lista.map((c) => {
      const scaduta = c.scadenza && new Date(c.scadenza) < new Date(new Date().toDateString());
      const link = safeUrl(c.link);
      return `<article class="card deal" ${scaduta ? 'style="opacity:.5"' : ""}>
        <div>${c.categoria ? `<div class="cat">${h(c.categoria)}</div>` : ""}<h3>${h(c.negozio)}</h3></div>
        <div class="discount">${h(c.sconto)}</div>
        <div>${c.descrizione ? `<p>${h(c.descrizione)}</p>` : ""}
          ${c.indirizzo ? `<p class="meta">📍 <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.indirizzo)}" target="_blank" rel="noopener">${h(c.indirizzo)}</a></p>` : ""}
          ${link ? `<p class="meta">🔗 <a href="${link}" target="_blank" rel="noopener">Sito</a></p>` : ""}
          ${c.scadenza ? `<p class="meta">${scaduta ? "Scaduta il" : "Valida fino al"} ${fmtData(c.scadenza)}</p>` : ""}</div>
        ${c.come_ottenerlo ? `<div class="how">💡 ${h(c.come_ottenerlo)}</div>` : ""}
        ${puo("convenzioni") ? `<div class="row-actions" style="grid-column:1/-1"><button class="btn ghost small" data-edit="${c.id}">Modifica</button><button class="btn danger small" data-del="${c.id}">Elimina</button></div>` : ""}
      </article>`;
    }).join("") : `<div class="empty"><div class="big">🏷️</div><p>${q ? "Nessun risultato." : "Ancora nessuna convenzione."}</p></div>`;
    main.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => sheetConvenzione(conv.find((c) => c.id === b.dataset.edit))));
    main.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!(await dialogo({ testo: "Eliminare la convenzione?", ok: "Elimina", pericolo: true }))) return;
      await prova(() => api.eliminaConvenzione(b.dataset.del), "Eliminata"); tabConvenzioni(main);
    }));
  };
  main.innerHTML = `<input class="search" id="q" type="search" placeholder="Cerca negozio o categoria…" value="${h(state.cercaConv)}"><div id="conv-list"></div>`;
  main.querySelector("#q").oninput = (e) => { state.cercaConv = e.target.value; draw(); };
  draw();
}

function sheetConvenzione(c = {}) {
  const f = (id, label, attrs = "", val = "") => `<div class="field"><label for="${id}">${label}</label><input class="input" id="${id}" ${attrs} value="${h(val)}"></div>`;
  openSheet(c.id ? "Modifica convenzione" : "Nuova convenzione", `
    <form id="f-conv">
      ${f("negozio", "Negozio / attività", "required maxlength=80", c.negozio)}
      <div class="grid2">${f("sconto", "Sconto", 'required maxlength=40 placeholder="-15%"', c.sconto)}${f("categoria", 'Categoria <span class="opt">(facolt.)</span>', 'maxlength=30 placeholder="Officina"', c.categoria)}</div>
      <div class="field"><label for="descr">Descrizione <span class="opt">(facolt.)</span></label><textarea class="input" id="descr" rows="2" maxlength="300">${h(c.descrizione)}</textarea></div>
      ${f("come", 'Come ottenerla <span class="opt">(facolt.)</span>', 'maxlength=150 placeholder="Mostra l\'app alla cassa"', c.come_ottenerlo)}
      ${f("ind", 'Indirizzo <span class="opt">(facolt.)</span>', "maxlength=120", c.indirizzo)}
      <div class="grid2">${f("link", 'Sito <span class="opt">(facolt.)</span>', 'type=url placeholder="https://"', c.link)}${f("scad", 'Scadenza <span class="opt">(facolt.)</span>', "type=date", c.scadenza)}</div>
      <button class="btn accent block">Salva</button>
    </form>`, (root) => {
    root.querySelector("#f-conv").onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => root.querySelector("#" + id).value.trim() || null;
      try {
        await prova(() => api.salvaConvenzione({
          ...(c.id ? { id: c.id } : {}), negozio: v("negozio"), sconto: v("sconto"), categoria: v("categoria"),
          descrizione: v("descr"), come_ottenerlo: v("come"), indirizzo: v("ind"), link: v("link"), scadenza: v("scad"),
        }), "Salvata");
        closeSheet(); renderTab();
      } catch {}
    };
  });
}

// ---------- DIVISE -----------------------------------------------------
const STATI = {
  attesa: { lbl: "In attesa", ico: "⏳", cls: "st-wait" },
  confermata: { lbl: "Confermata", ico: "✓", cls: "st-ok" },
  pronta: { lbl: "Pronta da ritirare", ico: "📦", cls: "st-ready" },
  consegnata: { lbl: "Consegnata", ico: "🎉", cls: "st-done" },
  annullata: { lbl: "Annullata", ico: "✕", cls: "st-off" },
};
const GUIDA_TAGLIE = {
  default: [["XS", "84–88", "70–74"], ["S", "88–92", "74–78"], ["M", "92–96", "78–82"], ["L", "96–102", "82–88"], ["XL", "102–108", "88–94"], ["XXL", "108–114", "94–100"]],
};
const MOSTRA_GUIDA_TAGLIE = false; // attivare quando c'è la tabella misure reale del fornitore
const euro = (n) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

// disegno del capo (SVG generato, nessuna foto necessaria per la demo)
let svgN = 0;
const fotoOk = (u) => /^(https:\/\/|data:image\/)/i.test(u || "");
function disegnoCapo(c, cls = "") {
  if (fotoOk(c.foto_url)) return `<img class="capo-foto ${cls}" src="${h(c.foto_url)}" alt="${h(c.nome)}" loading="lazy">`;
  const id = "cp" + svgN++;
  const forme = {
    maglia: "M70 32 L55 37 L18 62 L33 98 L55 88 L55 176 L145 176 L145 88 L167 98 L182 62 L145 37 L130 32 Q100 52 70 32 Z",
    giacca: "M70 30 L55 35 L28 66 L14 152 L38 155 L55 96 L55 178 L145 178 L145 96 L162 155 L186 152 L172 66 L145 35 L130 30 Q100 50 70 30 Z",
    smanicato: "M70 30 L57 34 Q63 70 50 90 L50 176 L150 176 L150 90 Q137 70 143 34 L130 30 Q100 50 70 30 Z",
    salopette: "M72 18 L85 18 L89 72 L111 72 L115 18 L128 18 L133 82 L151 102 L154 172 L111 174 L100 132 L89 174 L46 172 L49 102 L67 82 Z",
    calze: "M78 16 L122 16 L122 116 Q122 138 144 148 L164 158 Q178 172 164 184 L96 184 Q76 184 78 160 Z",
  };
  const d = forme[c.tipo] || forme.maglia;
  const zip = ["maglia", "giacca", "smanicato"].includes(c.tipo);
  const banda = c.tipo === "calze" ? `<rect x="60" y="40" width="120" height="14" fill="${h(c.c2)}"/><rect x="60" y="62" width="120" height="6" fill="${h(c.c2)}"/>`
    : c.tipo === "salopette" ? `<rect x="40" y="148" width="130" height="10" fill="${h(c.c2)}"/>`
    : `<rect x="0" y="104" width="200" height="16" fill="${h(c.c2)}"/><rect x="0" y="126" width="200" height="5" fill="${h(c.c2)}"/>`;
  return `<svg class="capo-svg ${cls}" viewBox="0 0 200 200" aria-hidden="true">
    <defs><clipPath id="${id}"><path d="${d}"/></clipPath>
      <linearGradient id="${id}g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient></defs>
    <ellipse cx="100" cy="190" rx="62" ry="6" fill="#000" opacity=".12"/>
    <path d="${d}" fill="${h(c.c1)}" stroke="rgba(0,0,0,.25)" stroke-width="1.5"/>
    <g clip-path="url(#${id})">${banda}
      ${zip ? `<line x1="100" y1="46" x2="100" y2="180" stroke="rgba(255,255,255,.35)" stroke-width="2" stroke-dasharray="3 3"/>` : ""}
      ${c.tipo !== "calze" ? `<text x="${c.tipo === "salopette" ? 100 : 124}" y="${c.tipo === "salopette" ? 120 : 82}" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="800" font-size="20" text-anchor="middle" fill="${h(c.c2)}">SB</text>` : ""}
      <rect width="200" height="200" fill="url(#${id}g)"/></g>
  </svg>`;
}

function infoDisponibilita(c) {
  if (c.modalita === "ordine") {
    const chiusa = c.scadenza && new Date(c.scadenza) < new Date();
    return chiusa ? { txt: "Ordine chiuso", cls: "off" } : { txt: "Su ordinazione", cls: "order" };
  }
  const tot = c.taglie.reduce((a, t) => a + (t.disp || 0), 0);
  if (!tot) return { txt: "Su richiesta", cls: "order" };
  return tot <= 3 ? { txt: tot === 1 ? "Ultimo pezzo" : `Ultimi ${tot} pezzi`, cls: "low" } : { txt: "Disponibile subito", cls: "ok" };
}

async function tabDivise(main) {
  state.divisa = state.divisa || "catalogo";
  const [capi, mie, annullate] = await Promise.all([api.divise(), api.miePrenotazioni(), puo("divise") && api.annullate ? api.annullate().catch(() => []) : []]);
  const attive = mie.filter((p) => !["consegnata", "annullata"].includes(p.stato)).length;
  const ordineAperto = capi.filter((c) => c.modalita === "ordine" && c.scadenza && new Date(c.scadenza) > new Date())
    .sort((a, b) => a.scadenza.localeCompare(b.scadenza))[0];
  const giorni = ordineAperto ? Math.ceil((new Date(ordineAperto.scadenza) - new Date()) / 864e5) : 0;

  const seg = [["catalogo", "Catalogo"], ["mie", `Le mie${attive ? ` · ${attive}` : ""}`], ...(puo("divise") ? [["gestione", `Gestione${annullate.length ? ` ⚠️${annullate.length}` : ""}`]] : [])];
  main.innerHTML = `
    ${ordineAperto ? `<div class="order-banner"><div class="ob-num">${giorni}</div>
      <div><b>Ordine collettivo aperto</b><br><span>${giorni === 1 ? "giorno" : "giorni"} alla chiusura · ${new Date(ordineAperto.scadenza).toLocaleDateString("it-IT", { day: "numeric", month: "long" })}</span></div></div>` : ""}
    <div class="seg">${seg.map(([k, l]) => `<button data-seg="${k}" aria-pressed="${state.divisa === k}">${h(l)}</button>`).join("")}</div>
    <div id="div-body"></div>`;
  main.querySelectorAll("[data-seg]").forEach((b) => (b.onclick = () => { state.divisa = b.dataset.seg; tabDivise(main); }));
  const body = main.querySelector("#div-body");

  if (state.divisa === "catalogo") {
    const gruppi = [["ordine", "Su ordinazione", "Si prenota ora, si ordina tutti insieme al fornitore alla chiusura."],
      ["magazzino", "Pronti in sede", "Già disponibili: prenoti la taglia e la ritiri. Le taglie esaurite si possono richiedere per il prossimo riordino."],
      ["occasione", "Occasioni", "Capi delle stagioni passate a prezzo ridotto, fino a esaurimento."]];
    body.innerHTML = gruppi.map(([m, tit, sub]) => {
      const lista = capi.filter((c) => (m === "occasione" ? c.occasione : !c.occasione && c.modalita === m));
      if (!lista.length) return "";
      return `<div class="section-title">${tit}</div><p class="hint" style="margin-top:-2px">${sub}</p>
        <div class="shop-grid">${lista.map((c) => {
          const inf = infoDisponibilita(c);
          return `<button class="prod" data-capo="${h(c.id)}">
            <div class="prod-img" style="--tint:${h(c.c2)}">${disegnoCapo(c)}</div>
            <div class="prod-body"><div class="prod-name">${h(c.nome)}</div>
              <div class="prod-row"><span class="prod-price">${euro(c.prezzo)}</span><span class="avail ${inf.cls}">${inf.txt}</span></div></div>
          </button>`;
        }).join("")}</div>`;
    }).join("") || `<div class="empty"><div class="big">👕</div><p>Il catalogo è ancora vuoto.${puo("divise") ? "<br>Aggiungi il primo capo da <b>Gestione</b>." : ""}</p></div>`;
    body.querySelectorAll("[data-capo]").forEach((b) => (b.onclick = () => sheetCapo(capi.find((c) => c.id === b.dataset.capo), () => tabDivise(main))));
  }

  if (state.divisa === "mie") {
    const tot = mie.filter((p) => p.stato !== "annullata").reduce((a, p) => a + p.qta * p.capo.prezzo, 0);
    const daPagare = mie.filter((p) => p.stato !== "annullata" && !p.pagato).reduce((a, p) => a + p.qta * p.capo.prezzo, 0);
    body.innerHTML = mie.length ? `
      <div class="totbox"><div><span class="meta">Totale prenotato</span><strong>${euro(tot)}</strong></div>
        <div><span class="meta">Da pagare</span><strong class="${daPagare ? "due" : ""}">${euro(daPagare)}</strong></div></div>
      ${mie.map((p) => {
        const st = p.stato === "attesa" && p.capo.modalita === "magazzino" && !p.scalato ? { lbl: "Attesa riordino", ico: "⏳", cls: "st-wait" } : STATI[p.stato];
        return `<article class="card booking ${p.stato === "annullata" ? "is-off" : ""}">
          <div class="bk-img">${disegnoCapo(p.capo)}</div>
          <div class="grow"><div class="name">${h(p.capo.nome)}</div>
            <div class="meta">Taglia <b>${h(p.taglia)}</b> · ${p.qta} pz · ${euro(p.qta * p.capo.prezzo)}</div>
            <div class="row-actions" style="margin-top:8px;align-items:center">
              <span class="status ${st.cls}">${st.ico} ${st.lbl}</span>
              ${p.stato !== "annullata" ? `<span class="status ${p.pagato ? "st-ok" : "st-wait"}">${p.pagato ? "€ Pagato" : "€ Da pagare"}</span>` : ""}
            </div>
            ${["attesa", "confermata", "pronta"].includes(p.stato) ? `<button class="link-btn" data-ann="${h(p.id)}" style="margin-top:8px">Annulla prenotazione</button>` : ""}
          </div></article>`;
      }).join("")}
      <div class="card"><h3>💶 Come pagare</h3><p>Contanti al ritiro in sede, oppure bonifico:</p>
        <p class="meta">IBAN: IT00 X000 0000 0000 0000 0000 000 (esempio)<br>Causale: Divise – ${h(api.me.nome)} ${h(api.me.cognome)}</p></div>`
      : `<div class="empty"><div class="big">👕</div><p>Nessuna prenotazione.<br>Dai un'occhiata al catalogo!</p></div>`;
    body.querySelectorAll("[data-ann]").forEach((b) => (b.onclick = async () => {
      const pr = mie.find((x) => x.id === b.dataset.ann);
      const testo = pr?.stato === "pronta" ? "Il capo è già pronto per te in sede. Annullare comunque la prenotazione?" : "Annullare questa prenotazione?";
      if (!(await dialogo({ testo, ok: "Annulla prenotazione", pericolo: true }))) return;
      await prova(() => api.annullaPrenotazione(b.dataset.ann), "Prenotazione annullata"); tabDivise(main);
    }));
  }

  if (state.divisa === "gestione") await gestioneDivise(body, capi, () => tabDivise(main), annullate);
}

function sheetCapo(c, dopo) {
  const inf = infoDisponibilita(c);
  const chiuso = inf.cls === "off";
  const sel = { taglia: c.taglie.length === 1 ? c.taglie[0].t : null, qta: 1 };
  const guida = !MOSTRA_GUIDA_TAGLIE || c.tipo === "calze" ? "" : `<details class="more"><summary>📏 Guida alle taglie</summary>
    <table class="size-table"><thead><tr><th>Taglia</th><th>Torace cm</th><th>Vita cm</th></tr></thead><tbody>
    ${GUIDA_TAGLIE.default.map((r) => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</tbody></table>
    <p class="hint">Vestibilità aderente: tra due taglie, prendi la più grande. Misure d'esempio.</p></details>`;
  openSheet(c.nome, `
    <div class="prod-hero" style="--tint:${h(c.c2)}">${disegnoCapo(c, "big")}</div>
    <div class="prod-row" style="margin:12px 0 4px"><span class="prod-price big">${euro(c.prezzo)}</span><span class="avail ${inf.cls}">${inf.txt}</span></div>
    <p class="note" style="margin:6px 0 14px">${h(c.descrizione)}</p>
    ${c.modalita === "ordine" && c.scadenza ? `<p class="hint" style="margin:-6px 0 14px">🗓️ Prenotazioni fino al ${new Date(c.scadenza).toLocaleDateString("it-IT", { day: "numeric", month: "long" })}, poi si ordina al fornitore. Consegna stimata: 4–6 settimane.</p>` : ""}
    <div class="field"><span class="lbl">Taglia</span>
      <div class="sizes">${c.taglie.map((t) => {
        const esaurita = c.modalita === "magazzino" && !t.disp;
        return `<button type="button" class="size ${esaurita ? "zero" : ""}" data-t="${h(t.t)}" ${chiuso ? "disabled" : ""} aria-pressed="${sel.taglia === t.t}">${h(t.t)}
          ${c.modalita === "magazzino" ? `<small>${esaurita ? "0 · prenota" : t.disp <= 2 ? `ultim${t.disp === 1 ? "a" : "e"} ${t.disp}` : "disp."}</small>` : ""}</button>`;
      }).join("")}</div>
    </div>
    ${guida}
    <div class="field"><span class="lbl">Quantità</span>
      <div class="stepper"><button type="button" id="q-meno" aria-label="Meno">−</button><span id="q">1</span><button type="button" id="q-piu" aria-label="Più">+</button></div></div>
    <p class="hint" id="riordino" style="display:none">⏳ Taglia esaurita: la tua prenotazione vale come <b>richiesta per il prossimo riordino</b>. Ti avvisiamo quando arriva.</p>
    <div class="error" id="err"></div>
    <button class="btn accent block" id="b-pren" ${chiuso ? "disabled" : ""}>${chiuso ? inf.txt : "Prenota"}</button>
    <p class="hint" style="text-align:center">Nessun pagamento ora: paghi al ritiro o con bonifico.</p>`, (root) => {
    const dispSel = () => (c.modalita === "magazzino" && sel.taglia ? c.taglie.find((x) => x.t === sel.taglia).disp || 0 : null);
    const aggiorna = () => {
      root.querySelector("#q").textContent = sel.qta;
      const b = root.querySelector("#b-pren");
      const richiesta = dispSel() === 0;
      root.querySelector("#riordino").style.display = richiesta ? "" : "none";
      if (!chiuso) b.textContent = sel.taglia ? `${richiesta ? "Richiedi" : "Prenota"} ${sel.qta} × ${sel.taglia} · ${euro(sel.qta * c.prezzo)}` : "Scegli la taglia";
    };
    root.querySelectorAll(".size").forEach((b) => (b.onclick = () => {
      sel.taglia = b.dataset.t;
      root.querySelectorAll(".size").forEach((x) => x.setAttribute("aria-pressed", x === b));
      const d = dispSel();
      if (d && sel.qta > d) sel.qta = d;
      aggiorna();
    }));
    root.querySelector("#q-meno").onclick = () => { sel.qta = Math.max(1, sel.qta - 1); aggiorna(); };
    root.querySelector("#q-piu").onclick = () => {
      const d = dispSel();
      const max = d ? d : 10;
      sel.qta = Math.min(max, sel.qta + 1); aggiorna();
    };
    root.querySelector("#b-pren").onclick = async () => {
      if (!sel.taglia) return (root.querySelector("#err").textContent = "Scegli una taglia");
      try {
        await prova(() => api.prenota(c.id, sel.taglia, sel.qta), dispSel() === 0 ? "Richiesta registrata ⏳" : "Prenotato! 👕");
        state.divisa = "mie"; closeSheet(); dopo();
      } catch {}
    };
    aggiorna();
  });
}

const fmtDataOra = (d) => new Date(d).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

async function gestioneDivise(body, capi, dopo, annullate = []) {
  const pren = await api.tuttePrenotazioni();
  const daOrdinare = capi.map((c) => {
    // ordinazione: tutte le prenotazioni; magazzino: solo le richieste di riordino (taglie esaurite)
    const righe = pren.filter((p) => p.capo_id === c.id && (c.modalita === "ordine" || (p.stato === "attesa" && !p.scalato)));
    const perTaglia = c.taglie.map((t) => [t.t, righe.filter((p) => p.taglia === t.t).reduce((a, p) => a + p.qta, 0)]);
    return { c, perTaglia, tot: perTaglia.reduce((a, [, n]) => a + n, 0) };
  }).filter((x) => x.c.modalita === "ordine" || x.tot > 0);
  const incassato = pren.filter((p) => p.pagato).reduce((a, p) => a + p.qta * p.capo.prezzo, 0);
  const daIncassare = pren.filter((p) => !p.pagato).reduce((a, p) => a + p.qta * p.capo.prezzo, 0);
  const testoFornitore = daOrdinare.filter((x) => x.tot).map((x) =>
    `${x.c.nome}: ${x.perTaglia.filter(([, n]) => n).map(([t, n]) => `${n}×${t}`).join(", ")} (tot ${x.tot})`).join("\n");

  const boxAnnullate = annullate.length ? `
    <div class="section-title">⚠️ Annullate · ${annullate.length}</div>
    <div class="card annul">
      <p class="hint" style="margin-top:0">Restano qui finché non le elimini, così non perdi nessun annullamento. I pezzi a magazzino sono già tornati disponibili.</p>
      ${annullate.map((p) => {
        const chi = p.annullatore ? (p.annullata_da === p.socio_id ? "dal socio" : `da ${h(p.annullatore.nome)} ${h(p.annullatore.cognome)}${["admin", "superadmin"].includes(p.annullatore.ruolo) ? " (admin)" : ""}`) : "";
        return `<div class="list-item" style="align-items:flex-start">
          <span class="avatar" style="margin:0;background:var(--muted)">${h(iniziali(p.socio))}</span>
          <div class="grow"><div class="name">${h(p.socio?.nome)} ${h(p.socio?.cognome)}</div>
            <div class="meta">${h(p.capo.nome)} · <b>${h(p.taglia)}</b> × ${p.qta} · ${euro(p.qta * p.capo.prezzo)}${p.pagato ? " · <b>era pagato: da rimborsare</b>" : ""}</div>
            <div class="meta">Annullata ${p.annullata_at ? fmtDataOra(p.annullata_at) : ""} ${chi}</div></div>
          <button class="btn ghost small" data-elim="${h(p.id)}" aria-label="Elimina">✕</button>
        </div>`;
      }).join("")}
      ${annullate.length > 1 ? `<button class="btn danger small" id="b-elim-tutte" style="margin-top:10px">Elimina tutte (${annullate.length})</button>` : ""}
    </div>` : "";
  body.innerHTML = boxAnnullate + `
    <div class="totbox"><div><span class="meta">Incassato</span><strong>${euro(incassato)}</strong></div>
      <div><span class="meta">Da incassare</span><strong class="${daIncassare ? "due" : ""}">${euro(daIncassare)}</strong></div></div>

    <div class="section-title">Riepilogo per il fornitore</div>
    <div class="card">
      ${daOrdinare.length ? "" : `<p class="meta">Nessun capo da ordinare: qui compaiono gli ordini collettivi e le richieste di riordino delle taglie esaurite.</p>`}
      ${daOrdinare.map((x) => `<div class="sum-row"><div class="name">${h(x.c.nome)} <span class="meta">· ${x.tot} pz${x.c.modalita === "magazzino" ? " · riordino" : ""}</span></div>
        <div class="sum-sizes">${x.perTaglia.map(([t, n]) => `<span class="${n ? "has" : ""}"><small>${h(t)}</small>${n}</span>`).join("")}</div></div>`).join("")}
      <button class="btn ghost small" id="b-forn" style="margin-top:10px" ${testoFornitore ? "" : "disabled"}>📋 Copia ordine per il fornitore</button>
    </div>

    <div class="section-title">Prenotazioni · ${pren.length}</div>
    <div class="card">${pren.map((p) => `
      <div class="list-item" style="align-items:flex-start">
        <span class="avatar" style="margin:0">${h(iniziali(p.socio))}</span>
        <div class="grow"><div class="name">${h(p.socio?.nome)} ${h(p.socio?.cognome)}</div>
          <div class="meta">${h(p.capo.nome)} · <b>${h(p.taglia)}</b> × ${p.qta} · ${euro(p.qta * p.capo.prezzo)}</div>
          <div class="row-actions" style="margin-top:6px">
            <select class="mini-select" data-stato="${h(p.id)}">${["attesa", "confermata", "pronta", "consegnata"].map((s) => `<option value="${s}" ${p.stato === s ? "selected" : ""}>${STATI[s].ico} ${STATI[s].lbl}</option>`).join("")}</select>
            <button class="status ${p.pagato ? "st-ok" : "st-wait"} as-btn" data-pag="${h(p.id)}">${p.pagato ? "€ Pagato" : "€ Segna pagato"}</button>
            <button class="link-btn" data-annadm="${h(p.id)}">Annulla</button>
          </div></div>
      </div>`).join("") || `<p class="meta">Nessuna prenotazione.</p>`}</div>

    <div class="section-title">Capi in catalogo · ${capi.length}</div>
    <div class="card">
      <button class="btn accent block" id="b-capo">+ Aggiungi un capo</button>
      ${capi.map((c) => `
      <div class="list-item"><div class="bk-img small">${disegnoCapo(c)}</div>
        <div class="grow"><div class="name">${h(c.nome)}</div><div class="meta">${euro(c.prezzo)} · ${c.modalita === "ordine" ? "su ordinazione" + (c.scadenza ? " fino al " + new Date(c.scadenza).toLocaleDateString("it-IT", { day: "numeric", month: "short" }) : "") : "magazzino: " + c.taglie.map((t) => `${h(t.t)} ${t.disp ?? 0}`).join(" · ")}</div></div>
        <button class="btn ghost small" data-mod="${h(c.id)}">Modifica</button>
      </div>`).join("")}
    </div>`;

  body.querySelector("#b-capo").onclick = () => sheetEditorCapo(null, dopo);
  body.querySelectorAll("[data-mod]").forEach((b) => (b.onclick = () => sheetEditorCapo(capi.find((c) => c.id === b.dataset.mod), dopo)));
  body.querySelector("#b-forn").onclick = () => navigator.clipboard?.writeText(testoFornitore).then(() => toast("Ordine copiato")).catch(() => toast("Copia non riuscita"));
  body.querySelectorAll("[data-stato]").forEach((s) => (s.onchange = async () => {
    await prova(() => api.aggiornaPrenotazione(s.dataset.stato, { stato: s.value }), "Stato aggiornato"); dopo();
  }));
  body.querySelectorAll("[data-annadm]").forEach((b) => (b.onclick = async () => {
    const p = pren.find((x) => x.id === b.dataset.annadm);
    if (!(await dialogo({ testo: `Annullare la prenotazione di ${p.socio?.nome} ${p.socio?.cognome} (${p.capo.nome} ${p.taglia} × ${p.qta})?${p.scalato && p.stato !== "consegnata" ? " I pezzi tornano a magazzino." : ""}`, ok: "Annulla prenotazione", pericolo: true }))) return;
    await prova(() => api.annullaPrenotazione(p.id), "Prenotazione annullata"); dopo();
  }));
  body.querySelectorAll("[data-elim]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: "Eliminare definitivamente questo annullamento dall'elenco?", ok: "Elimina", pericolo: true }))) return;
    await prova(() => api.eliminaPrenotazione(b.dataset.elim), "Eliminata"); dopo();
  }));
  const bt = body.querySelector("#b-elim-tutte");
  if (bt) bt.onclick = async () => {
    if (!(await dialogo({ testo: `Eliminare definitivamente tutte le ${annullate.length} prenotazioni annullate?`, ok: "Elimina tutte", pericolo: true }))) return;
    await prova(async () => { for (const p of annullate) await api.eliminaPrenotazione(p.id); }, "Elenco svuotato"); dopo();
  };
  body.querySelectorAll("[data-pag]").forEach((b) => (b.onclick = async () => {
    const p = pren.find((x) => x.id === b.dataset.pag);
    await prova(() => api.aggiornaPrenotazione(p.id, { pagato: !p.pagato }), p.pagato ? "Segnato da pagare" : "Pagamento registrato"); dopo();
  }));
}


// riduce la foto (max 1000 px, JPEG) prima del caricamento
function riduciFoto(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1000 / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob((b) => (b ? res(b) : rej(new Error("Foto non leggibile"))), "image/jpeg", 0.85);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => rej(new Error("Formato foto non supportato"));
    img.src = URL.createObjectURL(file);
  });
}

const PRESET_TAGLIE = { "XS–XXL": ["XS", "S", "M", "L", "XL", "XXL"], "S–XXL": ["S", "M", "L", "XL", "XXL"], "Calze": ["36-39", "40-43", "44-47"], "Unica": ["Unica"] };

function sheetEditorCapo(capo, dopo) {
  const c = capo ? structuredClone(capo) : { nome: "", tipo: "maglia", c1: "#14171c", c2: "#ff5a1f", prezzo: "", descrizione: "", modalita: "ordine", scadenza: null, foto_url: null, taglie: PRESET_TAGLIE["XS–XXL"].map((t) => ({ t, disp: null })) };
  const scad = c.scadenza ? new Date(c.scadenza) : null;
  const scadVal = scad ? `${scad.getFullYear()}-${String(scad.getMonth() + 1).padStart(2, "0")}-${String(scad.getDate()).padStart(2, "0")}` : "";
  openSheet(capo ? "Modifica capo" : "Nuovo capo", `
    <form id="f-capo">
      <div class="prod-hero" id="ed-prev" style="--tint:${h(c.c2)}">${disegnoCapo(c, "big")}</div>
      <div class="row-actions" style="margin:10px 0 16px">
        <label class="btn ghost small" style="cursor:pointer">📷 <span id="ed-foto-lbl">${c.foto_url ? "Cambia foto" : "Aggiungi foto"}</span><input type="file" accept="image/*" id="ed-foto" hidden></label>
        <button type="button" class="btn ghost small" id="ed-nofoto" ${c.foto_url ? "" : 'style="display:none"'}>Usa il disegno</button>
      </div>
      <div class="field"><label for="ed-nome">Nome</label><input class="input" id="ed-nome" required maxlength="60" value="${h(c.nome)}" placeholder="Maglia estiva 2027"></div>
      <div class="grid2">
        <div class="field"><label for="ed-prezzo">Prezzo €</label><input class="input" id="ed-prezzo" type="number" min="0" step="0.5" required inputmode="decimal" value="${h(c.prezzo)}"></div>
        <div class="field"><label for="ed-tipo">Tipo</label><select class="input" id="ed-tipo">
          ${["maglia", "smanicato", "giacca", "salopette", "calze", "altro"].map((t) => `<option ${c.tipo === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      </div>
      <div class="field"><span class="lbl">Colori del disegno <span class="opt">(se non c'è la foto)</span></span>
        <div class="row-actions" style="margin:0"><input type="color" id="ed-c1" value="${h(c.c1)}" class="swatch"><input type="color" id="ed-c2" value="${h(c.c2)}" class="swatch"></div></div>
      <div class="field"><label for="ed-descr">Descrizione</label><textarea class="input" id="ed-descr" rows="2" maxlength="300">${h(c.descrizione)}</textarea></div>
      <div class="field"><span class="lbl">Come si prenota</span>
        <div class="seg" id="ed-mod">
          <button type="button" data-v="ordine" aria-pressed="${c.modalita === "ordine"}">Su ordinazione</button>
          <button type="button" data-v="magazzino" aria-pressed="${c.modalita === "magazzino"}">A magazzino</button></div></div>
      <div class="field"><label class="check"><input type="checkbox" id="ed-occ" ${c.occasione ? "checked" : ""}> In "Occasioni" (capo di stagioni passate)</label></div>
      <div class="field" id="ed-scad-box"><label for="ed-scad">Chiusura ordine <span class="opt">(facolt.)</span></label><input class="input" id="ed-scad" type="date" value="${scadVal}"></div>
      <div class="field"><span class="lbl">Taglie <span class="opt" id="ed-tg-hint"></span></span>
        <div class="chips" style="padding-top:0">${Object.keys(PRESET_TAGLIE).map((k) => `<button type="button" class="chip" data-preset="${h(k)}">${h(k)}</button>`).join("")}</div>
        <div id="ed-taglie"></div>
        <button type="button" class="link-btn" id="ed-add">+ aggiungi taglia</button></div>
      <div class="error" id="err"></div>
      <button class="btn accent block" id="ed-save">Salva</button>
      ${capo ? `<button type="button" class="btn danger block" id="ed-off" style="margin-top:10px">Togli dal catalogo</button>` : ""}
    </form>`, (root) => {
    const $ = (q) => root.querySelector(q);
    const leggiTaglie = () => [...root.querySelectorAll(".tg-row")].map((r) => ({
      t: r.querySelector(".tg-n").value.trim(), disp: c.modalita === "magazzino" ? Math.max(0, Number(r.querySelector(".tg-q").value) || 0) : null,
    })).filter((x) => x.t);
    const disegnaTaglie = () => {
      $("#ed-taglie").innerHTML = c.taglie.map((t) => `<div class="tg-row">
        <input class="input tg-n" value="${h(t.t)}" maxlength="12" aria-label="Taglia">
        ${c.modalita === "magazzino" ? `<input class="input tg-q" type="number" min="0" max="999" inputmode="numeric" value="${t.disp ?? 0}" aria-label="Pezzi">` : ""}
        <button type="button" class="icon-btn tg-x" aria-label="Rimuovi">✕</button></div>`).join("");
      $("#ed-tg-hint").textContent = c.modalita === "magazzino" ? "(taglia · pezzi in sede)" : "";
      root.querySelectorAll(".tg-x").forEach((b, i) => (b.onclick = () => { c.taglie = leggiTaglie(); c.taglie.splice(i, 1); disegnaTaglie(); }));
    };
    const anteprima = () => { $("#ed-prev").style.setProperty("--tint", c.c2); $("#ed-prev").innerHTML = disegnoCapo(c, "big"); $("#ed-nofoto").style.display = c.foto_url ? "" : "none"; $("#ed-foto-lbl").textContent = c.foto_url ? "Cambia foto" : "Aggiungi foto"; };
    const modalita = () => {
      root.querySelectorAll("#ed-mod button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === c.modalita));
      $("#ed-scad-box").style.display = c.modalita === "ordine" ? "" : "none";
      disegnaTaglie();
    };
    root.querySelectorAll("#ed-mod button").forEach((b) => (b.onclick = () => { c.taglie = leggiTaglie(); c.modalita = b.dataset.v; modalita(); }));
    root.querySelectorAll("[data-preset]").forEach((b) => (b.onclick = () => { c.taglie = PRESET_TAGLIE[b.dataset.preset].map((t) => ({ t, disp: 0 })); disegnaTaglie(); }));
    $("#ed-add").onclick = () => { c.taglie = leggiTaglie(); c.taglie.push({ t: "", disp: 0 }); disegnaTaglie(); root.querySelector(".tg-row:last-child .tg-n").focus(); };
    ["#ed-c1", "#ed-c2", "#ed-tipo"].forEach((q) => ($(q).oninput = () => { c.c1 = $("#ed-c1").value; c.c2 = $("#ed-c2").value; c.tipo = $("#ed-tipo").value; c.nome = $("#ed-nome").value; anteprima(); }));
    $("#ed-nofoto").onclick = () => { c.foto_url = null; anteprima(); };
    $("#ed-foto").onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      $("#ed-prev").innerHTML = `<div class="spinner"></div>`;
      try { c.foto_url = await api.caricaFoto(await riduciFoto(f)); toast("Foto caricata"); }
      catch (err) { toast("⚠️ " + err.message); }
      anteprima();
    };
    $("#f-capo").onsubmit = async (e) => {
      e.preventDefault();
      const taglie = leggiTaglie();
      if (!taglie.length) return ($("#err").textContent = "Inserisci almeno una taglia");
      if (new Set(taglie.map((t) => t.t)).size !== taglie.length) return ($("#err").textContent = "Ci sono taglie ripetute");
      const sv = $("#ed-scad").value;
      const dati = {
        ...(capo ? { id: capo.id } : {}), nome: $("#ed-nome").value.trim(), tipo: $("#ed-tipo").value, c1: $("#ed-c1").value, c2: $("#ed-c2").value,
        prezzo: Number($("#ed-prezzo").value), descrizione: $("#ed-descr").value.trim() || null, modalita: c.modalita,
        scadenza: c.modalita === "ordine" && sv ? new Date(`${sv}T23:59:00`).toISOString() : null, foto_url: c.foto_url || null, taglie,
        occasione: $("#ed-occ").checked,
      };
      $("#ed-save").disabled = true;
      try { await prova(() => api.salvaCapo(dati), "Capo salvato"); closeSheet(); dopo(); }
      catch { $("#ed-save").disabled = false; }
    };
    if (capo) $("#ed-off").onclick = async () => {
      if (!(await dialogo({ testo: `Togliere "${capo.nome}" dal catalogo? Le prenotazioni esistenti restano.`, ok: "Togli", pericolo: true }))) return;
      await prova(() => api.salvaCapo({ id: capo.id, attivo: false }), "Tolto dal catalogo"); closeSheet(); dopo();
    };
    modalita();
  });
}

// ---------- ALTRO (Profilo + Convenzioni) --------------------------------
async function tabAltro(main) {
  main.innerHTML = `<div class="seg" style="margin-bottom:8px">${ALTRO.map(([k, l]) => `<button data-altro="${k}" aria-pressed="${state.altro === k}">${l}</button>`).join("")}</div><div id="altro-body"></div>`;
  main.querySelectorAll("[data-altro]").forEach((b) => (b.onclick = () => { state.altro = b.dataset.altro; window.scrollTo(0, 0); renderShell(); }));
  const body = main.querySelector("#altro-body");
  await (state.altro === "sconti" ? tabConvenzioni(body) : state.altro === "accessi" ? tabAccessi(body) : state.altro === "fonti" ? tabFonti(body) : tabProfilo(body));
}

// ---------- ACCESSI (solo superadmin) ----------------------------------
function quando(d) {
  if (!d) return null;
  const x = new Date(d), oggi = new Date(), ieri = new Date(); ieri.setDate(oggi.getDate() - 1);
  const ora = x.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  if (x.toDateString() === oggi.toDateString()) return `oggi ${ora}`;
  if (x.toDateString() === ieri.toDateString()) return `ieri ${ora}`;
  const giorni = Math.floor((oggi - x) / 864e5);
  return giorni < 7 ? `${giorni} giorni fa` : x.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: giorni > 300 ? "numeric" : undefined });
}

async function tabAccessi(main) {
  const righe = await api.riepilogoAccessi();
  const stato = (r) => r.accessi_7g > 0 ? "attivo" : r.ultimo_accesso ? (r.accessi_30g > 0 ? "recente" : "inattivo") : r.n_dispositivi > 0 ? "collegato" : "mai";
  const conta = (st) => righe.filter((r) => stato(r) === st).length;
  state.accF = state.accF || "tutti"; state.accQ = state.accQ || "";
  const filtri = [["tutti", "Tutti", righe.length], ["attivo", "Attivi 7 gg", conta("attivo")], ["inattivo", "Inattivi 30+ gg", conta("inattivo")], ["mai", "Mai entrati", conta("mai")]];
  const ord = { attivo: 0, recente: 1, collegato: 2, inattivo: 3, mai: 4 };
  const draw = () => {
    const q = state.accQ.toLowerCase();
    const lista = righe.filter((r) => (state.accF === "tutti" || stato(r) === state.accF) && (!q || `${r.nome} ${r.cognome}`.toLowerCase().includes(q)))
      .sort((a, b) => ord[stato(a)] - ord[stato(b)] || (b.ultimo_accesso || "").localeCompare(a.ultimo_accesso || "") || a.cognome.localeCompare(b.cognome));
    main.querySelector("#acc-list").innerHTML = lista.map((r) => {
      const st = stato(r);
      const sotto = st === "mai" ? "⏳ Mai entrato: invito non ancora usato"
        : st === "collegato" ? `📱 Collegato (${r.n_dispositivi} disp.), nessun accesso registrato`
        : `Ultimo accesso: <b>${h(quando(r.ultimo_accesso))}</b> · ${r.accessi_30g} in 30 gg`;
      return `<div class="list-item acc-row" data-acc="${h(r.socio_id)}">
        <span class="dot dot-${st}" title="${st}"></span>
        <div class="grow"><div class="name">${h(r.cognome)} ${h(r.nome)} ${TAG_RUOLO[r.ruolo] || ""}${r.attivo ? "" : '<span class="tag off">disattivo</span>'}</div>
          <div class="meta">${sotto}</div></div><span class="meta">›</span></div>`;
    }).join("") || `<p class="meta">Nessun socio in questo filtro.</p>`;
    main.querySelectorAll("[data-acc]").forEach((el) => (el.onclick = () => sheetAccessiSocio(righe.find((r) => r.socio_id === el.dataset.acc))));
  };
  main.innerHTML = `
    <div class="acc-tiles">
      <div><strong>${conta("attivo")}</strong><span>attivi negli ultimi 7 giorni</span></div>
      <div><strong>${conta("attivo") + conta("recente")}</strong><span>attivi negli ultimi 30 giorni</span></div>
      <div><strong>${conta("mai")}</strong><span>mai entrati</span></div>
      <div><strong>${conta("inattivo")}</strong><span>inattivi da 30+ giorni</span></div>
    </div>
    <div class="chips">${filtri.map(([k, l, n]) => `<button class="chip" data-af="${k}" aria-pressed="${state.accF === k}">${l} <small>· ${n}</small></button>`).join("")}</div>
    <input class="search" id="acc-q" type="search" placeholder="Cerca socio…" value="${h(state.accQ)}">
    <div class="card" id="acc-list"></div>
    <p class="hint">Visibile solo al superadmin. Si registra al massimo un accesso ogni 30 minuti per dispositivo (data, ora e tipo di dispositivo); i dati più vecchi di 6 mesi si cancellano da soli. Il registro è attivo dal 26 novembre 2026: chi è entrato prima risulta "collegato" finché non riapre l'app.</p>`;
  main.querySelectorAll("[data-af]").forEach((b) => (b.onclick = () => { state.accF = b.dataset.af; tabAccessi(main); }));
  main.querySelector("#acc-q").oninput = (e) => { state.accQ = e.target.value; draw(); };
  draw();
}

async function sheetAccessiSocio(r) {
  openSheet(`${r.nome} ${r.cognome}`, `<div class="spinner"></div>`);
  try {
    const lista = await api.accessiSocio(r.socio_id);
    const root = $sheet.querySelector(".sheet");
    if (!root) return;
    root.innerHTML = `<div class="grab"></div><h2>${h(r.nome)} ${h(r.cognome)}</h2>
      <div class="acc-tiles" style="margin-top:0">
        <div><strong>${r.accessi_7g}</strong><span>accessi in 7 giorni</span></div>
        <div><strong>${r.accessi_30g}</strong><span>accessi in 30 giorni</span></div>
      </div>
      <div class="section-title">Ultimi accessi</div>
      <div class="card">${lista.length ? lista.map((a) => `<div class="list-item"><div class="grow"><div class="name">${h(new Date(a.at).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</div>
        <div class="meta">${h(a.dispositivo || "dispositivo")}</div></div></div>`).join("")
        : `<p class="meta">${r.n_dispositivi ? "Nessun accesso registrato dal 26/11/2026." : "Non ha ancora usato il suo invito."}</p>`}</div>`;
  } catch (e) { toast("⚠️ " + e.message); closeSheet(); }
}

// ---------- GARE -----------------------------------------------------
const CAT_GARE = { strada: { lbl: "Strada", ico: "🚴" }, mtb: { lbl: "MTB", ico: "🚵" }, gravel: { lbl: "Gravel", ico: "🪨" } };
const TIPI_GARA = { strada: ["Granfondo", "Mediofondo", "Cronometro", "Circuito", "Cicloturistica"], mtb: ["XC", "Marathon", "Granfondo MTB", "Enduro", "Ciclocross", "Cicloturistica"], gravel: ["Gravel", "Gravel race", "Cicloturistica"] };
const REGIONE_CASA = "Emilia-Romagna";
const REGIONI = ["Emilia-Romagna", "Abruzzo", "Basilicata", "Calabria", "Campania", "Friuli-Venezia Giulia", "Lazio", "Liguria", "Lombardia", "Marche", "Molise", "Piemonte", "Puglia", "Sardegna", "Sicilia", "Toscana", "Trentino-Alto Adige", "Umbria", "Valle d'Aosta", "Veneto", "San Marino", "Estero"];
const nomeSito = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "fonte"; } };

async function tabGare(main) {
  const gestore = puo("iscrizioni") && typeof api.tutteRichieste === "function";
  const [gare, iscr, imp, tutte] = await Promise.all([
    api.gare(),
    api.datiIscrizioni ? api.datiIscrizioni().catch(() => null) : null,
    api.impostazioni ? api.impostazioni().catch(() => ({})) : {},
    gestore ? api.tutteRichieste().catch(() => null) : null,
  ]);
  state.iscr = iscr; state.imp = imp || {}; state.gare = gare;
  state.gCat = state.gCat || null; state.gReg = state.gReg || null; state.gVista = state.gVista || "calendario";
  if (!iscr && ["mie", "gestione"].includes(state.gVista)) state.gVista = "calendario";
  if (state.gVista === "gestione" && !tutte) state.gVista = "calendario";
  const conSquadra = gare.filter((g) => g.adesioni.some((a) => a.stato === "vado"));
  const mieAttive = iscr ? iscr.mie.filter((r) => ["richiesta", "iscritto"].includes(r.stato) && !(r.stato === "iscritto" && r.pagato)).length : 0;
  const daGestire = tutte ? tutte.filter((r) => r.stato === "richiesta" || r.annullamento_richiesto || (r.stato === "iscritto" && r.bonifico_dichiarato_at && !r.pagato)).length : 0;
  const seg = `<div class="seg" style="margin-bottom:8px">
    <button data-gv="calendario" aria-pressed="${state.gVista === "calendario"}">Calendario</button>
    <button data-gv="squadra" aria-pressed="${state.gVista === "squadra"}">🙋 ${iscr ? "Chi va" : "Chi partecipa?"}${conSquadra.length ? ` · ${conSquadra.length}` : ""}</button>
    ${iscr ? `<button data-gv="mie" aria-pressed="${state.gVista === "mie"}">Iscrizioni${mieAttive ? ` · ${mieAttive}` : ""}</button>` : ""}
    ${tutte ? `<button data-gv="gestione" aria-pressed="${state.gVista === "gestione"}">Gestione${daGestire ? ` <span class="seg-dot">${daGestire}</span>` : ""}</button>` : ""}</div>`;
  const fab = document.getElementById("fab");
  if (fab) fab.style.display = ["mie", "gestione"].includes(state.gVista) ? "none" : "";
  if (state.gVista === "squadra") return vistaSquadra(main, gare, conSquadra, seg);
  if (state.gVista === "mie") return vistaMieIscrizioni(main, seg);
  if (state.gVista === "gestione") return vistaGestioneIscrizioni(main, seg, tutte);
  const conta = (c) => gare.filter((g) => g.categoria === c).length;
  const perCat = gare.filter((g) => !state.gCat || g.categoria === state.gCat);
  // Emilia-Romagna sempre per prima (anche senza gare), poi le altre regioni presenti in ordine alfabetico
  const regioni = [REGIONE_CASA, ...[...new Set(perCat.map((g) => g.regione).filter(Boolean))].filter((r) => r !== REGIONE_CASA).sort()];
  const perReg = (r) => perCat.filter((g) => g.regione === r).length;
  if (state.gReg && !regioni.includes(state.gReg)) state.gReg = null;
  const lista = perCat.filter((g) => !state.gReg || g.regione === state.gReg);

  let html = seg + `<div class="chips">
      <button class="chip" data-gc="" aria-pressed="${!state.gCat}">Tutte</button>
      ${Object.entries(CAT_GARE).map(([k, c]) => `<button class="chip" data-gc="${k}" aria-pressed="${state.gCat === k}">${c.ico} ${c.lbl}${conta(k) ? ` <small>· ${conta(k)}</small>` : ""}</button>`).join("")}
    </div>
    <div class="chips" style="padding-top:0">
      ${regioni.map((r) => `<button class="chip" data-gr="${h(r)}" aria-pressed="${state.gReg === r}">${h(r)} <small>· ${perReg(r)}</small></button>`).join("")}
      <button class="chip" data-gr="" aria-pressed="${!state.gReg}">Tutta Italia <small>· ${perCat.length}</small></button></div>`;
  html += stripCircuiti();

  if (!lista.length) {
    const dove = [state.gCat && `di ${CAT_GARE[state.gCat].lbl}`, state.gReg && `in ${state.gReg}`].filter(Boolean).join(" ");
    html += `<div class="empty"><div class="big">🏁</div><p><b>Nessuna gara ${dove} in calendario.</b>${puo("gare") ? "<br>Aggiungila con il pulsante + Gara." : ""}</p></div>`;
  } else {
    let mese = null;
    for (const g of lista) {
      const d = new Date(g.data + "T12:00:00");
      const k = `${d.getFullYear()}-${d.getMonth()}`;
      if (k !== mese) { mese = k; html += `<div class="day"><h2>${h(d.toLocaleDateString("it-IT", { month: "long" }))}</h2><small>${d.getFullYear()}</small></div>`; }
      html += cardGara(g, d);
    }
  }
  main.innerHTML = html;
  attivaGare(main, gare);
  main.querySelectorAll("[data-gc]").forEach((b) => (b.onclick = () => { state.gCat = b.dataset.gc || null; tabGare(main); }));
  main.querySelectorAll("[data-gr]").forEach((b) => (b.onclick = () => { state.gReg = b.dataset.gr || null; tabGare(main); }));
  main.querySelectorAll("[data-circv]").forEach((b) => (b.onclick = () => sheetCircuitoDettaglio(b.dataset.circv, () => tabGare(main))));
}

function attivaGare(main, gare) {
  state.gAperte ??= new Set();
  main.querySelectorAll("[data-gopen]").forEach((c) => (c.onclick = (e) => {
    if (e.target.closest("button, a")) return;
    c.classList.toggle("open");
    c.classList.contains("open") ? state.gAperte.add(c.dataset.gopen) : state.gAperte.delete(c.dataset.gopen);
  }));
  main.querySelectorAll("[data-gv]").forEach((b) => (b.onclick = () => { state.gVista = b.dataset.gv; window.scrollTo(0, 0); tabGare(main); }));
  main.querySelectorAll("[data-ad]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const [id, st] = b.dataset.ad.split("|");
    const g = gare.find((x) => x.id === id);
    const attuale = g.adesioni.find((a) => a.socio_id === api.me.id)?.stato;
    const nuovo = attuale === st ? null : st;
    await prova(() => api.aderisciGara(id, nuovo), nuovo === "vado" ? (state.gVista === "squadra" ? "Ti sei aggregato! 🏁" : "Ci vai! 🏁") : nuovo === "interessa" ? "Segnata come interessante" : "Tolta");
    tabGare(main);
  }));
  main.querySelectorAll("[data-gmod]").forEach((b) => (b.onclick = () => sheetGara(gare.find((x) => x.id === b.dataset.gmod))));
  attivaIscrizioni(main, () => tabGare(main));
  main.querySelectorAll("[data-gdel]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: "Eliminare questa gara dal calendario?", ok: "Elimina", pericolo: true }))) return;
    await prova(() => api.eliminaGara(b.dataset.gdel), "Gara eliminata"); tabGare(main);
  }));
}

// Riepilogo: solo le gare dove qualcuno ha detto "Ci vado", con i nomi
function vistaSquadra(main, gare, lista, seg) {
  let html = seg + `<p class="hint" style="margin:4px 2px 6px">Le gare a cui partecipano i soci. Tocca <b>Mi aggrego</b> per unirti e organizzarvi insieme.</p>`;
  if (!lista.length) {
    html += `<div class="empty"><div class="big">🙋</div><p><b>Ancora nessuno ha messo "Ci vado".</b><br>Apri il Calendario e segna le gare a cui parteciperai.</p></div>`;
  } else {
    let mese = null;
    for (const g of lista) {
      const d = new Date(g.data + "T12:00:00");
      const k = `${d.getFullYear()}-${d.getMonth()}`;
      if (k !== mese) { mese = k; html += `<div class="day"><h2>${h(d.toLocaleDateString("it-IT", { month: "long" }))}</h2><small>${d.getFullYear()}</small></div>`; }
      html += cardGara(g, d, true);
    }
  }
  main.innerHTML = html;
  attivaGare(main, gare);
}

function cardGara(g, d, dettaglio = false) {
  const mio = g.adesioni.find((a) => a.socio_id === api.me.id)?.stato;
  const vanno = g.adesioni.filter((a) => a.stato === "vado"), interessati = g.adesioni.filter((a) => a.stato === "interessa");
  const persone = [...vanno, ...interessati];
  const txt = [vanno.length && `${vanno.length} ${vanno.length === 1 ? "ci va" : "ci vanno"}`, interessati.length && `${interessati.length} interessat${interessati.length === 1 ? "o" : "i"}`].filter(Boolean).join(" · ");
  const link = safeUrl(g.link);
  const loc = g.localita ? `${g.localita}${g.provincia ? ` (${g.provincia})` : ""}` : "";
  const sotto = [CAT_GARE[g.categoria]?.ico, [g.tipo || CAT_GARE[g.categoria]?.lbl, loc].filter(Boolean).join(" · ")].filter(Boolean).join(" ");
  const aperta = state.gAperte?.has(g.id + (dettaglio ? "|d" : ""));
  const miaIscr = richiestaAttiva("g", g.id);
  const stato = (miaIscr ? `<span class="rmio ${miaIscr.stato === "iscritto" ? "vado" : ""}" title="${miaIscr.stato === "iscritto" ? "Sei iscritto" : "Iscrizione richiesta"}">${miaIscr.stato === "iscritto" ? "✓ Iscritto" : "📝"}</span>` : "") +
    (mio === "vado" ? `<span class="rmio vado">✓ Ci vai</span>` : mio === "interessa" ? `<span class="rmio">★</span>` : "");
  return `<article class="race compact ${aperta ? "open" : ""}" data-gopen="${g.id}${dettaglio ? "|d" : ""}">
    <div class="rdate"><b>${String(d.getDate()).padStart(2, "0")}</b><span>${h(d.toLocaleDateString("it-IT", { weekday: "short" }))}</span></div>
    <div class="rmain">
      <div class="rname">${h(g.nome)}</div>
      <div class="rmeta">${h(sotto)}</div>
    </div>
    <div class="rside">${stato}${vanno.length ? `<span class="rcount" title="${h(txt)}">🙋 ${vanno.length}</span>` : ""}<span class="rchev">⌄</span></div>
    <div class="rdet">
      ${g.circuito ? `<div class="rmeta">🏆 ${h(g.circuito)}</div>` : ""}
      ${g.note ? `<p class="note">${h(g.note)}</p>` : ""}
      ${link ? `<a class="src" href="${link}" target="_blank" rel="noopener">Dettagli e iscrizioni: ${h(nomeSito(g.link))} ↗</a>` : ""}
      ${persone.length ? `<div class="chi-va">
        ${vanno.length ? `<div><b>🙋 Ci vanno (${vanno.length}):</b> ${vanno.map((p) => h(`${p.nome} ${p.cognome}`)).join(", ")}</div>` : ""}
        ${interessati.length ? `<div class="meta">🤔 Interessati: ${interessati.map((p) => h(`${p.nome} ${p.cognome}`)).join(", ")}</div>` : ""}
      </div>` : `<div class="meta">Nessuno ancora: sii il primo!</div>`}
      <div class="row-actions" style="margin:8px 0 0">
        <button class="btn small ${mio === "interessa" ? "going" : "ghost"}" data-ad="${g.id}|interessa">${mio === "interessa" ? "✓ " : ""}Mi interessa</button>
        <button class="btn small ${mio === "vado" ? "going" : "accent"}" data-ad="${g.id}|vado">${mio === "vado" ? "✓ Ci vado" : dettaglio ? "Mi aggrego" : "Ci vado"}</button>
      </div>
      ${bloccoIscrizione(g)}
      ${puo("gare") ? `<div class="row-actions" style="margin:6px 0 0"><button class="link-btn" data-gmod="${g.id}">Modifica</button><button class="link-btn" data-gdel="${g.id}">Elimina</button></div>` : ""}
    </div>
  </article>`;
}

// ---------- ISCRIZIONI ALLE GARE (richieste dei soci) ---------------------
const isoGiorno = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const oggiISO = () => isoGiorno(new Date());
const spostaGiorni = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoGiorno(d); };
const ggMm = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" });
const giornoEsteso = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("it-IT", { weekday: "long", day: "2-digit", month: "2-digit" });
const euro2 = (n) => Number(n).toLocaleString("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const ibanSpazi = (s) => String(s || "").replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();
const STATI_ISCR = {
  richiesta: { lbl: "Richiesta inviata", ico: "⏳", cls: "st-wait" },
  iscritto: { lbl: "Iscritto", ico: "✓", cls: "st-ok" },
  rifiutata: { lbl: "Non iscritto", ico: "✕", cls: "st-off" },
  annullata: { lbl: "Annullata", ico: "✕", cls: "st-off" },
};

// un "evento" a cui ci si iscrive: una gara oppure un circuito
function eventoDa(tipo, id) {
  if (tipo === "g") {
    const g = state.gare?.find((x) => x.id === id);
    return g && { tipo, id, nome: g.nome, data: g.data, link: g.link, gara_id: id, circuito_id: null };
  }
  const c = state.iscr?.circuiti.find((x) => x.id === id);
  return c && { tipo, id, nome: c.nome, data: null, link: c.link, gara_id: null, circuito_id: id, stagione: c.stagione };
}
const eventoDiRichiesta = (r) => (r.gara_id
  ? { tipo: "g", id: r.gara_id, nome: r.gara?.nome || "Gara", data: r.gara?.data, link: r.gara?.link }
  : { tipo: "c", id: r.circuito_id, nome: r.circuito?.nome || "Circuito", data: null, link: r.circuito?.link });
const richiestaAttiva = (tipo, id) => state.iscr?.mie.find((r) => (tipo === "g" ? r.gara_id : r.circuito_id) === id && ["richiesta", "iscritto"].includes(r.stato));
// una gara può far parte di più circuiti: nel campo "Circuito" i nomi sono separati da " · "
const circuitiDiGara = (g) => (g.circuito || "").split(/\s+·\s+/).map((n) => n.trim().toLowerCase()).filter(Boolean)
  .map((n) => state.iscr?.circuiti.find((c) => c.nome.trim().toLowerCase() === n)).filter(Boolean);

function quoteDi(tipo, id) {
  return (state.iscr?.quote || []).filter((q) => (tipo === "g" ? q.gara_id : q.circuito_id) === id)
    .sort((a, b) => (a.scadenza || "9999").localeCompare(b.scadenza || "9999"));
}
// Scaglione valido per chi chiede oggi (con il margine di giorni) e per chi iscrive (fino alla scadenza vera)
function infoQuote(tipo, id) {
  const lista = quoteDi(tipo, id);
  const marg = Number(state.imp?.margine_giorni ?? 2) || 0;
  const oggi = oggiISO();
  const att = lista.find((q) => !q.scadenza || spostaGiorni(q.scadenza, -marg) >= oggi) || null;
  const succ = att ? lista[lista.indexOf(att) + 1] || null : null;
  return {
    lista, att, succ, chiuse: lista.length > 0 && !att,
    entroSocio: att?.scadenza ? spostaGiorni(att.scadenza, -marg) : null,
    entroIscr: att?.scadenza ? spostaGiorni(att.scadenza, -1) : null,
  };
}
// per chi gestisce: scaglione ancora acquistabile oggi (fino al giorno di scadenza compreso)
function scadenzaGestore(tipo, id) {
  const lista = quoteDi(tipo, id), oggi = oggiISO();
  const att = lista.find((q) => !q.scadenza || q.scadenza >= oggi) || null;
  const succ = att ? lista[lista.indexOf(att) + 1] || null : null;
  const entro = att?.scadenza ? (spostaGiorni(att.scadenza, -1) < oggi ? oggi : spostaGiorni(att.scadenza, -1)) : null;
  return { att, succ, entro };
}

function bloccoIscrizione(g) {
  if (!state.iscr) return "";
  const q = infoQuote("g", g.id);
  const mia = richiestaAttiva("g", g.id);
  const cnt = state.iscr.conteggi.find((c) => c.gara_id === g.id);
  const circs = circuitiDiGara(g);
  const puoQuote = puo("gare") || puo("iscrizioni");
  return `<div class="iscr">
    <div class="iscr-h">Iscrizione tramite la squadra</div>
    ${q.lista.length ? `<div class="q-list">${q.lista.map((x) => `<div class="q-row ${x === q.att ? "on" : ""} ${q.att && q.lista.indexOf(x) < q.lista.indexOf(q.att) ? "off" : ""}">
        <span>${x.scadenza ? `fino al ${ggMm(x.scadenza)}` : "ultimo scaglione / sul posto"}${x === q.att ? ' <small>quota attuale</small>' : ""}</span><b>${euro2(x.importo)}</b></div>`).join("")}
      <div class="meta" style="margin-top:4px">Più le spese di iscrizione del sito dell'organizzatore.</div></div>` : ""}
    ${!mia && q.att && q.entroSocio ? `<div class="q-avviso">⏰ Richiedi entro <b>${h(giornoEsteso(q.entroSocio))}</b> per la quota di ${euro2(q.att.importo)}.${q.succ ? ` Dopo, ${euro2(q.succ.importo)}.` : ""}</div>` : ""}
    ${cnt?.iscritti ? `<div class="meta">🏁 Sbubbikers iscritti: <b>${cnt.iscritti}</b>${cnt.richieste ? ` · ${cnt.richieste} in attesa` : ""}</div>` : cnt?.richieste ? `<div class="meta">📝 Richieste in attesa: ${cnt.richieste}</div>` : ""}
    ${mia ? `<div class="row-actions" style="align-items:center;margin-top:6px"><span class="status ${STATI_ISCR[mia.stato].cls}">${STATI_ISCR[mia.stato].ico} ${STATI_ISCR[mia.stato].lbl}</span>
        <button class="btn ghost small" data-vediiscr>${mia.stato === "iscritto" && !mia.pagato ? "Dati per il bonifico" : "Dettagli"}</button></div>`
      : q.chiuse ? `<div class="meta" style="margin-top:6px">Le iscrizioni tramite la squadra sono chiuse.</div>`
      : `<button class="btn accent block" style="margin-top:8px" data-iscr="g|${g.id}">🙋 Chiedi l'iscrizione</button>`}
    ${circs.map((circ) => { const miaCirc = richiestaAttiva("c", circ.id);
      return miaCirc ? `<div class="meta" style="margin-top:8px">🏆 Abbonamento ${h(circ.nome)}: <b>${STATI_ISCR[miaCirc.stato].lbl.toLowerCase()}</b></div>` : ""; }).join("")}
    ${puoQuote ? `<div><button class="link-btn" style="margin-top:10px" data-quote="g|${g.id}">💶 ${q.lista.length ? "Modifica" : "Inserisci"} le quote di iscrizione</button></div>` : ""}
  </div>`;
}

// Circuiti: ci si abbona dalla scheda del circuito, non dalla singola gara
function stripCircuiti() {
  const circ = (state.iscr?.circuiti || []).filter((c) => !state.gCat || !c.categoria || c.categoria === state.gCat);
  if (!circ.length) return "";
  return `<div class="section-title" style="margin-top:6px">🏆 Circuiti · abbonamenti</div>
    <div class="circ-strip">${circ.map((c) => {
      const tappe = (state.gare || []).filter((g) => circuitiDiGara(g).some((x) => x.id === c.id)).length;
      const q = infoQuote("c", c.id), mia = richiestaAttiva("c", c.id);
      return `<button type="button" class="circ-card" data-circv="${c.id}">
        <span class="circ-nome">${h(c.nome)}</span>
        <span class="meta">${c.categoria ? `${CAT_GARE[c.categoria].ico} ` : ""}${tappe} tapp${tappe === 1 ? "a" : "e"}${c.stagione ? ` · ${h(c.stagione)}` : ""}</span>
        ${mia ? `<span class="status ${STATI_ISCR[mia.stato].cls}">${STATI_ISCR[mia.stato].ico} ${STATI_ISCR[mia.stato].lbl}</span>`
          : q.att ? `<span class="circ-q">${euro2(q.att.importo)}${q.entroSocio ? ` <small>entro il ${ggMm(q.entroSocio)}</small>` : ""}</span>` : q.chiuse ? `<span class="meta">Abbonamenti chiusi</span>` : ""}
      </button>`;
    }).join("")}</div>`;
}

function sheetCircuitoDettaglio(id, dopo) {
  const c = state.iscr?.circuiti.find((x) => x.id === id);
  if (!c) return;
  const tappe = (state.gare || []).filter((g) => circuitiDiGara(g).some((x) => x.id === id));
  const q = infoQuote("c", id), mia = richiestaAttiva("c", id), link = safeUrl(c.link);
  openSheet(c.nome, `
    <p class="meta" style="margin-top:-6px">${c.categoria ? `${CAT_GARE[c.categoria].ico} ${CAT_GARE[c.categoria].lbl} · ` : ""}${c.stagione ? `stagione ${h(c.stagione)} · ` : ""}${tappe.length} tappe in calendario</p>
    <div class="iscr" style="border-top:0;margin-top:0;padding-top:0">
      <div class="iscr-h">Abbonamento al circuito</div>
      ${q.lista.length ? `<div class="q-list">${q.lista.map((x) => `<div class="q-row ${x === q.att ? "on" : ""} ${q.att && q.lista.indexOf(x) < q.lista.indexOf(q.att) ? "off" : ""}">
        <span>${x.scadenza ? `fino al ${ggMm(x.scadenza)}` : "ultimo scaglione"}${x === q.att ? " <small>quota attuale</small>" : ""}</span><b>${euro2(x.importo)}</b></div>`).join("")}</div>` : `<p class="meta">Quote non ancora inserite.</p>`}
      ${!mia && q.att && q.entroSocio ? `<div class="q-avviso">⏰ Richiedi entro <b>${h(giornoEsteso(q.entroSocio))}</b> per ${euro2(q.att.importo)}.${q.succ ? ` Dopo, ${euro2(q.succ.importo)}.` : ""}</div>` : ""}
      ${c.note ? `<p class="hint">${h(c.note)}</p>` : ""}
      ${mia ? `<div class="row-actions" style="align-items:center"><span class="status ${STATI_ISCR[mia.stato].cls}">${STATI_ISCR[mia.stato].ico} ${STATI_ISCR[mia.stato].lbl}</span><button class="btn ghost small" data-vediiscr>Dettagli</button></div>`
        : q.chiuse ? `<p class="meta">Gli abbonamenti tramite la squadra sono chiusi.</p>`
        : `<button class="btn accent block" data-iscr="c|${c.id}">🏆 Iscrivimi al circuito completo</button>`}
      ${link ? `<p style="text-align:center;margin:10px 0 0"><a href="${link}" target="_blank" rel="noopener">Pagina del circuito ↗</a></p>` : ""}
      ${puo("gare") || puo("iscrizioni") ? `<div style="text-align:center"><button class="link-btn" style="margin-top:8px" data-quote="c|${c.id}">💶 Quote dell'abbonamento</button></div>` : ""}
    </div>
    <div class="section-title">Tappe</div>
    <div class="card">${tappe.length ? tappe.map((g) => `<div class="list-item"><div class="grow"><div class="name">${h(g.nome)}</div>
      <div class="meta">${h(new Date(g.data + "T12:00:00").toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" }))}${g.localita ? ` · ${h(g.localita)}${g.provincia ? ` (${h(g.provincia)})` : ""}` : ""}</div></div></div>`).join("")
      : `<p class="meta" style="margin:0">Nessuna tappa nel calendario.</p>`}</div>
    <p class="hint">Per iscriverti a una sola tappa, aprila nel calendario e tocca <b>Chiedi l'iscrizione</b>.</p>`, (root) => {
    attivaIscrizioni(root, () => { closeSheet(); dopo(); });
  });
}

function attivaIscrizioni(root, dopo) {
  root.querySelectorAll("[data-iscr]").forEach((b) => (b.onclick = () => { const [t, id] = b.dataset.iscr.split("|"); sheetRichiestaIscrizione(eventoDa(t, id), dopo); }));
  root.querySelectorAll("[data-quote]").forEach((b) => (b.onclick = () => { const [t, id] = b.dataset.quote.split("|"); sheetQuote(eventoDa(t, id), dopo); }));
  root.querySelectorAll("[data-vediiscr]").forEach((b) => (b.onclick = () => { state.gVista = "mie"; window.scrollTo(0, 0); dopo(); }));
}

function testoQuotaPrevista(ev) {
  const q = infoQuote(ev.tipo, ev.id);
  if (!q.att) return "Te la comunica chi gestisce le iscrizioni, <b>più le spese di iscrizione</b>.";
  return `<b>${euro2(q.att.importo)} + spese di iscrizione</b>${q.entroIscr ? `, se l'iscrizione viene fatta entro il ${ggMm(q.entroIscr)}` : ""}.`;
}

function sheetRichiestaIscrizione(ev, dopo) {
  if (!ev) return toast("Evento non trovato, aggiorna la pagina");
  const testo = state.imp?.testo_conferma_iscrizione || "Confermo di richiedere l'iscrizione a questo evento. Sarà mio obbligo annullare la richiesta in caso di problemi e provvederò al pagamento della quota dovuta mediante bonifico.";
  openSheet("Richiesta di iscrizione", `
    <p class="iscr-ev"><b>${h(ev.nome)}</b><br><span class="meta">${ev.data ? h(new Date(ev.data + "T12:00:00").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })) : `Circuito${ev.stagione ? ` · stagione ${h(ev.stagione)}` : ""} · un'unica iscrizione per tutto il circuito`}</span></p>
    <div class="q-box"><div class="meta">QUOTA PREVISTA</div><div>${testoQuotaPrevista(ev)}</div>
      <div class="hint">L'importo esatto da bonificare te lo comunica chi gestisce le iscrizioni quando ti iscrive.</div></div>
    <div class="field"><label for="i-nota">Note per chi ti iscrive <span class="opt">(facolt., es. percorso lungo o corto)</span></label>
      <input class="input" id="i-nota" maxlength="300"></div>
    <label class="check conferma"><input type="checkbox" id="i-ok"><span>${h(testo)}</span></label>
    <div class="error" id="err"></div>
    <div class="grid2"><button class="btn ghost" id="i-no">Annulla</button><button class="btn accent" id="i-si" disabled>Conferma richiesta</button></div>
    <p class="hint" style="text-align:center">Il pulsante si attiva dopo aver messo la spunta.</p>`, (root) => {
    const ok = root.querySelector("#i-ok"), si = root.querySelector("#i-si");
    ok.onchange = () => { si.disabled = !ok.checked; };
    root.querySelector("#i-no").onclick = closeSheet;
    si.onclick = async () => {
      if (!ok.checked) return;
      si.disabled = true;
      try {
        await api.richiediIscrizione({ gara_id: ev.gara_id, circuito_id: ev.circuito_id, nota: root.querySelector("#i-nota").value });
        toast("Richiesta inviata 🙋"); closeSheet(); state.gVista = "mie"; window.scrollTo(0, 0); dopo();
      } catch (e) { root.querySelector("#err").textContent = e.message || e; si.disabled = false; }
    };
  });
}

// ----- le mie iscrizioni
function rigaCopia(lbl, mostra, valore) {
  return `<div class="pay-row"><div class="grow"><span class="pay-lbl">${lbl}</span><span class="pay-val">${h(mostra)}</span></div>
    <button class="btn ghost small copy" data-copy="${h(valore)}" aria-label="Copia ${h(lbl)}">Copia</button></div>`;
}
function causaleIscrizione(r) {
  return `Iscrizione ${api.me.cognome} ${api.me.nome} a ${eventoDiRichiesta(r).nome}`.replace(/\s+/g, " ").slice(0, 140);
}
function boxPagamento(r) {
  const iban = String(state.imp?.iban || "").replace(/\s+/g, ""), int = state.imp?.intestatario || "";
  if (!iban) return `<p class="meta">Importo da bonificare: <b>${euro2(r.importo)}</b>. Chiedi i dati per il bonifico a chi gestisce le iscrizioni.</p>`;
  const caus = causaleIscrizione(r);
  const tutto = `Importo: ${euro2(r.importo)}\nIntestato a: ${int}\nIBAN: ${iban}\nCausale: ${caus}`;
  return `<div class="pay">
    ${rigaCopia("Importo", euro2(r.importo), Number(r.importo).toFixed(2).replace(".", ","))}
    ${rigaCopia("Intestato a", int, int)}
    ${rigaCopia("IBAN", ibanSpazi(iban), iban)}
    ${rigaCopia("Causale", caus, caus)}
    <button class="link-btn copy" data-copy="${h(tutto)}" style="margin-top:8px">Copia tutti i dati</button>
  </div>
  <div class="warnbox">⚠️ L'IBAN della società è solo questo. Se ricevi un IBAN diverso via messaggio o email, non pagare e avvisa il presidente.</div>`;
}

async function vistaMieIscrizioni(main, seg) {
  const mie = state.iscr.mie;
  const attive = mie.filter((r) => ["richiesta", "iscritto"].includes(r.stato));
  const altre = mie.filter((r) => !["richiesta", "iscritto"].includes(r.stato));
  const card = (r) => {
    const ev = eventoDiRichiesta(r), st = STATI_ISCR[r.stato];
    let corpo = "";
    if (r.stato === "richiesta") {
      corpo = `<p class="meta">Richiesta il ${fmtData(r.created_at)}${r.quota_prevista != null ? ` · quota prevista ${euro2(r.quota_prevista)} + spese` : ""}${r.nota_socio ? ` · nota: ${h(r.nota_socio)}` : ""}</p>
        <p class="hint">Quando verrai iscritto, qui compariranno l'importo e i dati per il bonifico.</p>
        <button class="link-btn" data-annr="${r.id}">Annulla la richiesta</button>`;
    } else if (r.stato === "iscritto") {
      corpo = r.pagato
        ? `<p class="meta">Quota ${euro2(r.importo)} · <b>pagamento ricevuto ✅</b></p>`
        : boxPagamento(r) + (r.bonifico_dichiarato_at
          ? `<p class="meta" style="margin-top:10px">Bonifico segnalato il ${fmtData(r.bonifico_dichiarato_at)}: in attesa di verifica.</p>`
          : `<button class="btn accent block" style="margin-top:12px" data-bonif="${r.id}">Ho fatto il bonifico</button>`);
      corpo += r.annullamento_richiesto
        ? `<p class="meta" style="margin-top:8px">Annullamento richiesto: in attesa di risposta.</p>`
        : `<div style="text-align:center;margin-top:10px"><button class="link-btn" data-annr="${r.id}">Chiedi l'annullamento</button></div>`;
    } else if (r.stato === "rifiutata" && r.nota_admin) {
      corpo = `<p class="meta">Motivo: ${h(r.nota_admin)}</p>`;
    }
    return `<article class="card iscr-card ${["annullata", "rifiutata"].includes(r.stato) ? "is-off" : ""}">
      <div class="name">${h(ev.nome)}</div>
      <div class="meta">${ev.data ? h(new Date(ev.data + "T12:00:00").toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "long" })) : "Circuito completo"}</div>
      <div class="row-actions" style="margin:8px 0"><span class="status ${st.cls}">${st.ico} ${st.lbl}</span></div>
      ${corpo}</article>`;
  };
  main.innerHTML = seg + (mie.length ? `
    ${attive.map(card).join("") || `<div class="empty" style="padding:28px 12px"><p>Nessuna iscrizione in corso.</p></div>`}
    ${altre.length ? `<details class="chiusi"><summary>Annullate e non iscritte · ${altre.length}</summary>${altre.map(card).join("")}</details>` : ""}`
    : `<div class="empty"><div class="big">📝</div><p><b>Nessuna richiesta di iscrizione.</b><br>Apri una gara nel Calendario e tocca <b>Chiedi l'iscrizione</b>.</p></div>`);
  attivaGare(main, state.gare);
  const dopo = () => tabGare(main);
  main.querySelectorAll(".copy").forEach((b) => (b.onclick = () => {
    navigator.clipboard?.writeText(b.dataset.copy).then(() => {
      const t = b.textContent; b.textContent = "Copiato ✓"; toast("Copiato"); setTimeout(() => { b.textContent = t; }, 1500);
    }).catch(() => toast("Copia non riuscita"));
  }));
  main.querySelectorAll("[data-bonif]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: "Confermi di aver fatto il bonifico? Chi gestisce le iscrizioni lo verificherà.", ok: "Sì, l'ho fatto" }))) return;
    await prova(() => api.segnalaBonifico(b.dataset.bonif), "Grazie! Bonifico segnalato"); dopo();
  }));
  main.querySelectorAll("[data-annr]").forEach((b) => (b.onclick = async () => {
    const r = mie.find((x) => x.id === b.dataset.annr);
    const testo = r.stato === "iscritto"
      ? "Sei già stato iscritto: la richiesta di annullamento arriva a chi gestisce le iscrizioni. La quota potrebbe non essere rimborsabile."
      : "Annullare la richiesta di iscrizione?";
    if (!(await dialogo({ testo, ok: r.stato === "iscritto" ? "Chiedi annullamento" : "Annulla richiesta", pericolo: true }))) return;
    await prova(() => api.annullaRichiesta(r.id), r.stato === "iscritto" ? "Annullamento richiesto" : "Richiesta annullata"); dopo();
  }));
}

// ----- gestione (chi ha il permesso "iscrizioni")
async function vistaGestioneIscrizioni(main, seg, tutte) {
  const dopo = () => tabGare(main);
  const nome = (r) => `${r.socio?.cognome || ""} ${r.socio?.nome || ""}`.trim();
  const chiave = (r) => (r.gara_id ? `g|${r.gara_id}` : `c|${r.circuito_id}`);
  const gruppi = (lista) => {
    const m = new Map();
    for (const r of lista) { const k = chiave(r); if (!m.has(k)) m.set(k, { k, ev: eventoDiRichiesta(r), righe: [] }); m.get(k).righe.push(r); }
    return [...m.values()];
  };
  const oggi = oggiISO();
  const daFare = gruppi(tutte.filter((r) => r.stato === "richiesta")).map((gr) => ({ ...gr, ...scadenzaGestore(gr.ev.tipo, gr.ev.id) }))
    .sort((a, b) => (a.entro || a.ev.data || "9999").localeCompare(b.entro || b.ev.data || "9999"));
  const annRich = tutte.filter((r) => r.stato === "iscritto" && r.annullamento_richiesto);
  const daVerificare = tutte.filter((r) => r.stato === "iscritto" && r.bonifico_dichiarato_at && !r.pagato);
  const iscritti = gruppi(tutte.filter((r) => r.stato === "iscritto" && (!r.gara?.data || r.gara.data >= oggi)));
  const chiuse = tutte.filter((r) => ["annullata", "rifiutata"].includes(r.stato)).reverse();
  state.selIscr = {};

  const boxDaFare = daFare.map((gr) => {
    const urg = gr.entro && spostaGiorni(oggi, 2) >= gr.entro;
    const sel = state.selIscr[gr.k] ??= new Set(gr.righe.map((r) => r.id));
    const link = safeUrl(gr.ev.link);
    return `<div class="card todo ${urg ? "urgent" : ""}">
      <div class="todo-h"><div class="grow"><div class="name">${h(gr.ev.nome)}</div>
        <div class="meta ${urg ? "due" : ""}">${gr.entro ? `Iscrivi entro ${h(giornoEsteso(gr.entro))}${gr.att ? ` · ${euro2(gr.att.importo)}` : ""}` : gr.att ? `Quota ${euro2(gr.att.importo)}` : "Quote non inserite"}${gr.ev.data ? ` · gara il ${ggMm(gr.ev.data)}` : ""}</div></div>
        ${gr.succ && gr.att ? `<span class="tag admin">poi +${h(euro2(gr.succ.importo - gr.att.importo))}</span>` : ""}</div>
      ${gr.righe.map((r) => `<div class="todo-row"><label class="check"><input type="checkbox" data-sel="${gr.k}|${r.id}" ${sel.has(r.id) ? "checked" : ""}>
          <span><b>${h(nome(r))}</b>${r.nota_socio ? `<br><span class="meta">${h(r.nota_socio)}</span>` : ""}<br><span class="meta">chiesta il ${fmtData(r.created_at)}</span></span></label>
          <button class="link-btn" data-rif="${r.id}">Rifiuta</button></div>`).join("")}
      <div class="grid2" style="margin-top:10px">
        <div class="field" style="margin:0"><label for="imp-${gr.k}">Importo da bonificare € *</label><input class="input" id="imp-${gr.k}" data-imp="${gr.k}" inputmode="decimal" placeholder="es. 38,50"></div>
        <div class="field" style="margin:0"><label for="sp-${gr.k}">di cui spese €</label><input class="input" id="sp-${gr.k}" data-sp="${gr.k}" inputmode="decimal" placeholder="0,00"></div>
      </div>
      <p class="hint">Importo a persona, spese del sito comprese: è la cifra che il socio vedrà da bonificare.</p>
      <button class="btn accent block" data-okiscr="${gr.k}">Segna iscritti (${sel.size}) e invia i dati di pagamento</button>
      <div class="row-actions"><button class="btn ghost small" data-copianomi="${gr.k}">📋 Copia i nomi</button>
        ${link ? `<a class="btn ghost small" href="${link}" target="_blank" rel="noopener">Sito iscrizioni ↗</a>` : ""}
        <button class="btn ghost small" data-quote="${gr.k}">💶 Quote</button></div>
    </div>`;
  }).join("");

  const riga = (r, azioni) => `<div class="list-item" style="align-items:flex-start"><div class="grow"><div class="name">${h(nome(r))}</div>
    <div class="meta">${h(eventoDiRichiesta(r).nome)}${r.importo != null ? ` · ${euro2(r.importo)}` : ""}${r.bonifico_dichiarato_at ? ` · bonifico segnalato il ${fmtData(r.bonifico_dichiarato_at)}` : ""}</div></div>${azioni}</div>`;

  main.innerHTML = seg + `
    <div class="row-actions" style="margin:4px 0 6px"><button class="btn ghost small" id="b-cal">📅 Scadenze nel calendario del telefono</button></div>
    <div class="section-title">Da fare${daFare.length ? ` · ${daFare.reduce((a, g) => a + g.righe.length, 0)}` : ""}</div>
    ${boxDaFare || `<div class="card"><p class="meta" style="margin:0">Nessuna richiesta in attesa. 🎉</p></div>`}
    ${annRich.length ? `<div class="section-title">Annullamenti richiesti · ${annRich.length}</div><div class="card annul">
      <p class="hint" style="margin-top:0">Soci già iscritti che chiedono di annullare. Decidi tu se la quota si recupera.</p>
      ${annRich.map((r) => riga(r, `<div class="row-actions" style="margin:0;flex-direction:column"><button class="btn danger small" data-annok="${r.id}">Annulla</button><button class="btn ghost small" data-annno="${r.id}">Mantieni</button></div>`)).join("")}</div>` : ""}
    ${daVerificare.length ? `<div class="section-title">Bonifici da verificare · ${daVerificare.length}</div><div class="card">
      ${daVerificare.map((r) => riga(r, `<button class="btn ghost small" data-pag="${r.id}|1">Ricevuto ✓</button>`)).join("")}</div>` : ""}
    <div class="section-title">Iscritti</div>
    ${iscritti.length ? iscritti.map((gr) => {
      const daInc = gr.righe.filter((r) => !r.pagato).reduce((a, r) => a + r.importo, 0);
      return `<details class="card iscr-gr"><summary><b>${h(gr.ev.nome)}</b> <span class="meta">· ${gr.righe.length} iscritt${gr.righe.length === 1 ? "o" : "i"}${daInc ? ` · da incassare ${euro2(daInc)}` : " · tutto pagato"}</span></summary>
        ${gr.righe.map((r) => riga(r, `<button class="status ${r.pagato ? "st-ok" : "st-wait"} as-btn" data-pag="${r.id}|${r.pagato ? 0 : 1}">${r.pagato ? "€ Pagato" : "€ Segna pagato"}</button>`)).join("")}
        <button class="btn ghost small" style="margin-top:8px" data-copianomi="${gr.k}|iscritti">📋 Copia i nomi</button></details>`;
    }).join("") : `<div class="card"><p class="meta" style="margin:0">Nessun iscritto alle prossime gare.</p></div>`}
    ${chiuse.length ? `<details class="chiusi"><summary>Annullate e rifiutate · ${chiuse.length}</summary><div class="card">
      ${chiuse.map((r) => riga(r, `<button class="btn ghost small" data-elimr="${r.id}" aria-label="Elimina">✕</button>`)).join("")}</div></details>` : ""}
    <div class="section-title">Circuiti · ${state.iscr.circuiti.length}</div>
    <div class="card">
      <p class="hint" style="margin-top:0">Per i circuiti con un'unica iscrizione per tutte le tappe. Le gare del calendario con questo nome nel campo "Circuito" mostrano il pulsante "Iscrivimi al circuito completo". Se una gara fa parte di più circuiti, separa i nomi con " · ".</p>
      <button class="btn accent block" id="b-circ">+ Aggiungi un circuito</button>
      ${state.iscr.circuiti.map((c) => `<div class="list-item"><div class="grow"><div class="name">${h(c.nome)}</div>
        <div class="meta">${[c.categoria && CAT_GARE[c.categoria]?.lbl, c.stagione].filter(Boolean).map(h).join(" · ") || "&nbsp;"}</div></div>
        <button class="btn ghost small" data-quote="c|${c.id}">💶 Quote</button><button class="btn ghost small" data-circ="${c.id}">Modifica</button></div>`).join("")}
    </div>
    ${isSuper() ? `<div class="section-title">Dati per il bonifico</div><div class="card">
      <p class="hint" style="margin-top:0">Visibili a tutti i soci iscritti. Solo tu (superadmin) puoi cambiarli.</p>
      ${[["intestatario", "Intestato a"], ["iban", "IBAN"], ["margine_giorni", "Giorni di margine per le richieste"], ["testo_conferma_iscrizione", "Testo della spunta di conferma"]].map(([k, l]) => `
        <div class="list-item"><div class="grow"><div class="meta">${l}</div><div>${h(k === "iban" ? ibanSpazi(state.imp[k]) : state.imp[k] || "—")}</div></div>
        <button class="btn ghost small" data-impo="${k}">Modifica</button></div>`).join("")}
    </div>` : ""}`;

  attivaGare(main, state.gare);
  attivaIscrizioni(main, dopo);
  const num = (v) => { const x = Number(String(v || "").replace(/\s|€/g, "").replace(",", ".")); return v && !isNaN(x) ? Math.round(x * 100) / 100 : null; };
  main.querySelector("#b-cal").onclick = sheetCalendarioIscrizioni;
  main.querySelector("#b-circ").onclick = () => sheetCircuito({}, dopo);
  main.querySelectorAll("[data-circ]").forEach((b) => (b.onclick = () => sheetCircuito(state.iscr.circuiti.find((c) => c.id === b.dataset.circ), dopo)));
  main.querySelectorAll("[data-sel]").forEach((c) => (c.onchange = () => {
    const [t, id, rid] = c.dataset.sel.split("|"); const k = `${t}|${id}`;
    c.checked ? state.selIscr[k].add(rid) : state.selIscr[k].delete(rid);
    main.querySelector(`[data-okiscr="${k}"]`).textContent = `Segna iscritti (${state.selIscr[k].size}) e invia i dati di pagamento`;
  }));
  main.querySelectorAll("[data-okiscr]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.okiscr, gr = daFare.find((g) => g.k === k), ids = [...state.selIscr[k]];
    const imp = num(main.querySelector(`[data-imp="${k}"]`).value), sp = num(main.querySelector(`[data-sp="${k}"]`).value);
    if (!ids.length) return toast("Seleziona almeno un socio");
    if (!imp || imp <= 0) { main.querySelector(`[data-imp="${k}"]`).focus(); return toast("⚠️ Inserisci l'importo da bonificare, spese comprese"); }
    if (sp != null && sp > imp) return toast("⚠️ Le spese non possono superare l'importo");
    if (!(await dialogo({ testo: `Segnare come iscritti ${ids.length} soci a "${gr.ev.nome}"? Ognuno vedrà da bonificare ${euro2(imp)}.`, ok: "Segna iscritti" }))) return;
    b.disabled = true;
    try { await prova(() => api.segnaIscritti(ids, imp, sp), "Iscritti segnati ✓"); delete state.selIscr[k]; dopo(); } catch { b.disabled = false; }
  }));
  main.querySelectorAll("[data-copianomi]").forEach((b) => (b.onclick = () => {
    const [t, id, quali] = b.dataset.copianomi.split("|");
    const gr = (quali === "iscritti" ? iscritti : daFare).find((g) => g.k === `${t}|${id}`);
    const righe = quali === "iscritti" ? gr.righe : gr.righe.filter((r) => state.selIscr[gr.k]?.has(r.id));
    const testo = `${gr.ev.nome}\n` + righe.map((r) => nome(r) + (r.nota_socio ? ` (${r.nota_socio})` : "")).join("\n");
    navigator.clipboard?.writeText(testo).then(() => toast(`${righe.length} nomi copiati`)).catch(() => toast("Copia non riuscita"));
  }));
  main.querySelectorAll("[data-rif]").forEach((b) => (b.onclick = async () => {
    const motivo = await dialogo({ testo: "Motivo (lo vede il socio), es. iscrizioni chiuse, posti esauriti:", input: "", ok: "Rifiuta", max: 300 });
    if (motivo === null || motivo === undefined) return;
    await prova(() => api.aggiornaRichiesta(b.dataset.rif, { stato: "rifiutata", nota_admin: motivo.trim() || null }), "Richiesta rifiutata"); dopo();
  }));
  main.querySelectorAll("[data-annok]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: "Confermare l'annullamento dell'iscrizione?", ok: "Annulla iscrizione", pericolo: true }))) return;
    await prova(() => api.aggiornaRichiesta(b.dataset.annok, { stato: "annullata" }), "Iscrizione annullata"); dopo();
  }));
  main.querySelectorAll("[data-annno]").forEach((b) => (b.onclick = async () => {
    await prova(() => api.aggiornaRichiesta(b.dataset.annno, { annullamento_richiesto: false }), "Iscrizione mantenuta"); dopo();
  }));
  main.querySelectorAll("[data-pag]").forEach((b) => (b.onclick = async () => {
    const [id, v] = b.dataset.pag.split("|");
    await prova(() => api.aggiornaRichiesta(id, { pagato: v === "1" }), v === "1" ? "Pagamento registrato" : "Segnato da pagare"); dopo();
  }));
  main.querySelectorAll("[data-elimr]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: "Eliminare definitivamente dall'elenco?", ok: "Elimina", pericolo: true }))) return;
    await prova(() => api.eliminaRichiesta(b.dataset.elimr), "Eliminata"); dopo();
  }));
  main.querySelectorAll("[data-impo]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.impo;
    const v = await dialogo({ testo: { iban: "Nuovo IBAN della società. Attenzione: lo vedranno tutti i soci per i bonifici.", intestatario: "Intestatario del conto", margine_giorni: "Quanti giorni prima della scadenza di uno scaglione i soci devono fare la richiesta per avere quella quota?", testo_conferma_iscrizione: "Testo della spunta di conferma" }[k], input: state.imp[k] || "", ok: "Salva", max: k === "testo_conferma_iscrizione" ? 600 : 60 });
    if (v === null || v === undefined || !v.trim()) return;
    let val = v.trim();
    if (k === "iban") { val = val.replace(/\s+/g, "").toUpperCase(); if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(val)) return toast("⚠️ IBAN non valido"); }
    if (k === "margine_giorni" && !/^\d{1,2}$/.test(val)) return toast("⚠️ Inserisci un numero di giorni");
    await prova(() => api.salvaImpostazione(k, val), "Salvato"); dopo();
  }));
}

function sheetQuote(ev, dopo) {
  if (!ev) return toast("Evento non trovato");
  let righe = quoteDi(ev.tipo, ev.id).map((q) => ({ scadenza: q.scadenza || "", importo: String(q.importo).replace(".", ",") }));
  if (!righe.length) righe = [{ scadenza: "", importo: "" }];
  openSheet("Quote di iscrizione", `
    <p class="meta" style="margin-top:-6px"><b>${h(ev.nome)}</b></p>
    <p class="hint">Una riga per scaglione: fino a che giorno vale e quanto costa. Lascia la data vuota per l'ultimo scaglione (o "sul posto"). Le spese del sito non vanno qui: le aggiungi quando segni gli iscritti.</p>
    <div id="q-righe"></div>
    <button type="button" class="link-btn" id="q-add">+ aggiungi scaglione</button>
    <div class="error" id="err"></div>
    <button class="btn accent block" id="q-save">Salva quote</button>`, (root) => {
    const $ = (q) => root.querySelector(q);
    const leggi = () => [...root.querySelectorAll(".q-ed")].map((r) => ({ scadenza: r.querySelector(".q-d").value, importo: r.querySelector(".q-i").value }));
    const draw = () => {
      $("#q-righe").innerHTML = righe.map((r, i) => `<div class="q-ed">
        <input class="input q-d" type="date" value="${h(r.scadenza)}" aria-label="Valida fino al">
        <input class="input q-i" inputmode="decimal" value="${h(r.importo)}" placeholder="€" aria-label="Importo">
        <button type="button" class="icon-btn" data-x="${i}" aria-label="Rimuovi">✕</button></div>`).join("");
      root.querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => { righe = leggi(); righe.splice(Number(b.dataset.x), 1); draw(); }));
    };
    $("#q-add").onclick = () => { righe = leggi(); righe.push({ scadenza: "", importo: "" }); draw(); };
    $("#q-save").onclick = async () => {
      const lista = leggi().filter((r) => r.importo.trim() || r.scadenza);
      const out = [];
      for (const r of lista) {
        const imp = Number(r.importo.replace(/\s|€/g, "").replace(",", "."));
        if (!r.importo.trim() || isNaN(imp) || imp < 0) return ($("#err").textContent = "Ogni scaglione deve avere un importo valido");
        out.push({ scadenza: r.scadenza || null, importo: Math.round(imp * 100) / 100 });
      }
      if (out.filter((r) => !r.scadenza).length > 1) return ($("#err").textContent = "Solo un scaglione può essere senza data");
      if (new Set(out.map((r) => r.scadenza)).size !== out.length) return ($("#err").textContent = "Due scaglioni hanno la stessa data");
      $("#q-save").disabled = true;
      try { await prova(() => api.salvaQuote({ gara_id: ev.gara_id, circuito_id: ev.circuito_id }, out), "Quote salvate"); closeSheet(); dopo(); }
      catch { $("#q-save").disabled = false; }
    };
    draw();
  });
}

function sheetCircuito(c = {}, dopo) {
  const cat = { v: c.categoria || null };
  openSheet(c.id ? "Modifica circuito" : "Nuovo circuito", `
    <form id="f-circ">
      <div class="field"><label for="ci-nome">Nome</label><input class="input" id="ci-nome" required maxlength="80" value="${h(c.nome)}" placeholder="Trofeo …"></div>
      <p class="hint" style="margin-top:-8px">Scrivilo uguale al campo "Circuito" delle gare, così le tappe mostrano il pulsante di iscrizione al circuito.</p>
      <div class="field"><span class="lbl">Categoria <span class="opt">(facolt.)</span></span>
        <div class="choice" id="ci-cat">${Object.entries(CAT_GARE).map(([k, x]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${cat.v === k}">${x.ico} ${x.lbl}</button>`).join("")}</div></div>
      <div class="grid2">
        <div class="field"><label for="ci-st">Stagione <span class="opt">(facolt.)</span></label><input class="input" id="ci-st" maxlength="20" value="${h(c.stagione)}" placeholder="2027"></div>
        <div class="field"><label for="ci-link">Link iscrizioni</label><input class="input" id="ci-link" type="url" value="${h(c.link)}" placeholder="https://"></div>
      </div>
      <div class="error" id="err"></div>
      <button class="btn accent block" id="ci-save">Salva</button>
      ${c.id ? `<button type="button" class="btn danger block" id="ci-off" style="margin-top:10px">Togli il circuito</button>` : ""}
    </form>`, (root) => {
    const $ = (q) => root.querySelector(q);
    root.querySelectorAll("#ci-cat .chip").forEach((b) => (b.onclick = () => { cat.v = cat.v === b.dataset.v ? null : b.dataset.v; root.querySelectorAll("#ci-cat .chip").forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === cat.v)); }));
    $("#f-circ").onsubmit = async (e) => {
      e.preventDefault();
      const link = $("#ci-link").value.trim() || null;
      if (link && !/^https?:\/\//i.test(link)) return ($("#err").textContent = "Il link deve iniziare con https://");
      $("#ci-save").disabled = true;
      try {
        await prova(() => api.salvaCircuito({ ...(c.id ? { id: c.id } : {}), nome: $("#ci-nome").value.trim(), categoria: cat.v, stagione: $("#ci-st").value.trim() || null, link }), "Circuito salvato");
        closeSheet(); dopo();
      } catch { $("#ci-save").disabled = false; }
    };
    if (c.id) $("#ci-off").onclick = async () => {
      if (!(await dialogo({ testo: `Togliere il circuito "${c.nome}"? Le richieste già fatte restano.`, ok: "Togli", pericolo: true }))) return;
      await prova(() => api.salvaCircuito({ id: c.id, attivo: false }), "Circuito tolto"); closeSheet(); dopo();
    };
  });
}

async function sheetCalendarioIscrizioni() {
  let url;
  try { url = await api.linkCalendario(false); } catch (e) { return toast("⚠️ " + (e.message || e)); }
  const draw = (root) => {
    const webcal = url.replace(/^https?:\/\//, "webcal://");
    root.querySelector("#cal-body").innerHTML = `
      <a class="btn accent block" href="${h(webcal)}">📅 Aggiungi al calendario</a>
      <button class="btn ghost block" id="cal-copia" style="margin-top:10px">Copia il link</button>
      <div class="card"><h3>Google Calendar</h3><ol class="steps">
        <li>Copia il link qui sopra</li><li>Da computer apri <b>calendar.google.com</b> → <b>Altri calendari</b> → <b>+</b> → <b>Da URL</b></li>
        <li>Incolla e conferma: dopo qualche ora compare anche sul telefono</li></ol></div>
      <div class="card"><h3>iPhone</h3><p>Tocca <b>Aggiungi al calendario</b> e poi <b>Iscriviti</b>.</p></div>
      <p class="hint">Il link è personale e segreto: non condividerlo. Se perdi il permesso di gestire le iscrizioni smette di funzionare.</p>
      <button class="link-btn" id="cal-nuovo">Genera un link nuovo (quello vecchio smette di funzionare)</button>`;
    root.querySelector("#cal-copia").onclick = () => navigator.clipboard?.writeText(url).then(() => toast("Link copiato")).catch(() => toast("Copia non riuscita"));
    root.querySelector("#cal-nuovo").onclick = async () => {
      if (!(await dialogo({ testo: "Generare un link nuovo? Dovrai aggiungerlo di nuovo al calendario.", ok: "Genera" }))) return;
      url = await prova(() => api.linkCalendario(true), "Nuovo link creato"); draw(root);
    };
  };
  openSheet("Scadenze nel calendario", `
    <p class="hint" style="margin-top:-6px">Un calendario che si aggiorna da solo: per ogni gara con richieste in attesa trovi un promemoria il giorno prima della scadenza della quota, con avviso la sera prima e la mattina.</p>
    <div id="cal-body"></div>`, draw);
}

// ---------- fonti delle gare (solo superadmin) ---------------------------
const CAT_FONTI = { ...CAT_GARE, varie: { lbl: "Varie", ico: "🏁" } };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const IMPORT_AUTO = ["pianetamountainbike.it"];          // siti con import automatico (funzione "gare-import")
const PROV_REG = (() => {
  const m = {
    "Emilia-Romagna": "BO FE FC FO MO PR PC RA RE RN", "Marche": "AN AP FM MC PU PS", "Toscana": "AR FI GR LI LU MS PI PO PT SI",
    "Lombardia": "BG BS CO CR LC LO MN MI MB PV SO VA", "Veneto": "BL PD RO TV VE VR VI", "Piemonte": "AL AT BI CN NO TO VB VC",
    "Liguria": "GE IM SP SV", "Friuli-Venezia Giulia": "GO PN TS UD", "Trentino-Alto Adige": "BZ TN", "Valle d'Aosta": "AO",
    "Umbria": "PG TR", "Lazio": "FR LT RI RM VT", "Abruzzo": "AQ CH PE TE", "Molise": "CB IS", "Campania": "AV BN CE NA SA",
    "Puglia": "BA BT BR FG LE TA", "Basilicata": "MT PZ", "Calabria": "CS CZ KR RC VV",
    "Sicilia": "AG CL CT EN ME PA RG SR TP", "Sardegna": "CA CI NU OR OT SS SU VS OG", "San Marino": "SM", "Estero": "EE",
  };
  const r = {}; for (const [reg, ps] of Object.entries(m)) for (const p of ps.split(" ")) r[p] = reg; return r;
})();

async function tabFonti(main) {
  const fonti = await api.fontiGare();
  main.innerHTML = `
    <div class="card">
      <p class="hint" style="margin-top:0">Le pagine web con i calendari che ti interessano. Visibili solo a te. Aprile, e quando trovi una gara utile toccala con <b>+ Gara</b>: il calendario della squadra si compila con il link alla fonte già pronto.</p>
      <button class="btn accent block" id="f-nuova">+ Aggiungi pagina</button>
    </div>
    ${fonti.length ? `<div class="card">${fonti.map((f) => `
      <div class="list-item fonte">
        <div class="grow">
          <div><b>${h(CAT_FONTI[f.categoria]?.ico)} ${h(f.nome)}</b></div>
          <div class="meta"><a href="${safeUrl(f.url) || "#"}" target="_blank" rel="noopener" data-apri="${f.id}">${h(host(f.url))} ↗</a>
            · ${f.ultimo_controllo ? `controllata ${h(quando(f.ultimo_controllo))}` : "mai controllata"}</div>
          ${f.note ? `<div class="meta">${h(f.note)}</div>` : ""}
          <div class="f-act">
            <button class="btn ghost small" data-fok="${f.id}">✓ Controllata</button>
            ${IMPORT_AUTO.includes(host(f.url)) ? `<button class="btn accent small" data-fimp="${f.id}">⤓ Importa</button>` : ""}
            <button class="btn ghost small" data-fgara="${f.id}">+ Gara</button>
            <button class="btn ghost small" data-fmod="${f.id}">Modifica</button>
            <button class="btn danger small" data-fdel="${f.id}" aria-label="Elimina">✕</button>
          </div>
        </div>
      </div>`).join("")}</div>` : `<div class="empty"><p>Nessuna pagina salvata.</p></div>`}`;
  const trova = (id) => fonti.find((f) => f.id === id);
  main.querySelector("#f-nuova").onclick = () => sheetFonte({}, () => tabFonti(main));
  main.querySelectorAll("[data-fmod]").forEach((b) => (b.onclick = () => sheetFonte(trova(b.dataset.fmod), () => tabFonti(main))));
  main.querySelectorAll("[data-fok]").forEach((b) => (b.onclick = async () => { await prova(() => api.segnaFonteControllata(b.dataset.fok), "Segnata come controllata"); tabFonti(main); }));
  main.querySelectorAll("[data-fgara]").forEach((b) => (b.onclick = () => {
    const f = trova(b.dataset.fgara);
    sheetGara({ categoria: CAT_GARE[f.categoria] ? f.categoria : "mtb", link: f.url });
  }));
  main.querySelectorAll("[data-fimp]").forEach((b) => (b.onclick = () => sheetImportaGare(trova(b.dataset.fimp), () => tabFonti(main))));
  main.querySelectorAll("[data-fdel]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: `Eliminare la pagina "${trova(b.dataset.fdel).nome}"? Le gare già inserite restano.`, ok: "Elimina", pericolo: true }))) return;
    await prova(() => api.eliminaFonte(b.dataset.fdel), "Pagina eliminata"); tabFonti(main);
  }));
}

function sheetImportaGare(f, dopo) {
  const st = { regione: REGIONE_CASA, trovate: null, scelte: new Set(), esistenti: new Set(), cat: "tutte" };
  openSheet("Importa gare", `
    <p class="hint" style="margin-top:0">Da <b>${h(f.nome)}</b>. Vengono lette solo le gare future; scegli tu quali aggiungere al calendario della squadra, con il link alla fonte.</p>
    <div class="grid2">
      <div class="field"><label for="im-reg">Regione</label><select class="input" id="im-reg">
        <option value="">Tutta Italia</option>${REGIONI.filter((r) => r !== "San Marino").map((r) => `<option ${r === st.regione ? "selected" : ""}>${h(r)}</option>`).join("")}</select></div>
      <div class="field"><span class="lbl">&nbsp;</span><button class="btn accent block" id="im-cerca">Cerca gare</button></div>
    </div>
    <div id="im-res"></div>`, (root) => {
    const $ = (q) => root.querySelector(q);
    const draw = () => {
      const box = $("#im-res");
      if (!st.trovate) { box.innerHTML = ""; return; }
      const lista = st.trovate.filter((g) => st.cat === "tutte" || g.categoria === st.cat);
      const nuove = lista.filter((g) => !st.esistenti.has(g.link));
      const quante = lista.filter((g) => st.scelte.has(g.link)).length;
      const cats = [...new Set(st.trovate.map((g) => g.categoria))];
      box.innerHTML = !st.trovate.length ? `<div class="empty"><p>Nessuna gara futura trovata.</p></div>` : `
        ${cats.length > 1 ? `<div class="chips" style="margin:4px 0 8px">${["tutte", ...cats].map((c) => `<button class="chip" data-imc="${c}" aria-pressed="${st.cat === c}">${c === "tutte" ? "Tutte" : `${CAT_GARE[c].ico} ${CAT_GARE[c].lbl}`}</button>`).join("")}</div>` : ""}
        <div class="im-head"><span>${lista.length} gare · ${lista.length - nuove.length} già in calendario</span>
          <button class="link-btn" id="im-tutte">${nuove.length && nuove.every((g) => st.scelte.has(g.link)) ? "Deseleziona" : "Seleziona tutte"}</button></div>
        <div class="im-list">${lista.map((g) => {
          const gia = st.esistenti.has(g.link);
          return `<label class="im-row ${gia ? "gia" : ""}">
            <input type="checkbox" data-iml="${h(g.link)}" ${gia ? "disabled" : st.scelte.has(g.link) ? "checked" : ""}>
            <span class="im-d">${h(new Date(g.data + "T12:00").toLocaleDateString("it-IT", { day: "numeric", month: "short" }))}</span>
            <span class="grow"><b>${h(g.nome)}</b><small>${h(`${CAT_GARE[g.categoria]?.ico || ""} ${[g.tipo, g.localita && `${g.localita}${g.provincia ? ` (${g.provincia})` : ""}`].filter(Boolean).join(" · ")}`)}${gia ? " · già in calendario" : ""}</small></span>
          </label>`;
        }).join("")}</div>
        <button class="btn accent block" id="im-ok" ${quante ? "" : "disabled"} style="margin-top:12px">Aggiungi ${quante || ""} ${quante === 1 ? "gara" : "gare"} al calendario</button>`;
      box.querySelectorAll("[data-imc]").forEach((b) => (b.onclick = () => { st.cat = b.dataset.imc; draw(); }));
      box.querySelectorAll("[data-iml]").forEach((c) => (c.onchange = () => { c.checked ? st.scelte.add(c.dataset.iml) : st.scelte.delete(c.dataset.iml); draw(); }));
      $("#im-tutte") && ($("#im-tutte").onclick = () => {
        const tutte = nuove.every((g) => st.scelte.has(g.link));
        nuove.forEach((g) => (tutte ? st.scelte.delete(g.link) : st.scelte.add(g.link))); draw();
      });
      $("#im-ok") && ($("#im-ok").onclick = async () => {
        const sel = st.trovate.filter((g) => st.scelte.has(g.link) && !st.esistenti.has(g.link));
        $("#im-ok").disabled = true;
        try {
          await prova(() => api.inserisciGare(sel.map((g) => ({ categoria: g.categoria, nome: g.nome, data: g.data, tipo: g.tipo,
            localita: g.localita, provincia: g.provincia, regione: PROV_REG[g.provincia] || st.regione || null, link: g.link }))),
            `${sel.length} ${sel.length === 1 ? "gara aggiunta" : "gare aggiunte"} al calendario`);
          closeSheet(); dopo?.();
        } catch { $("#im-ok").disabled = false; }
      });
    };
    $("#im-reg").onchange = (e) => { st.regione = e.target.value; };
    $("#im-cerca").onclick = async () => {
      const b = $("#im-cerca"); b.disabled = true; b.textContent = "Cerco…";
      try {
        const [gare, cal] = await Promise.all([api.cercaGareFonte(f.id, st.regione), api.gare()]);
        st.trovate = gare.sort((a, c) => a.data.localeCompare(c.data)); st.scelte.clear(); st.cat = "tutte";
        st.esistenti = new Set(cal.map((g) => g.link).filter(Boolean));
        draw();
      } catch (e) { $("#im-res").innerHTML = `<div class="error">${h(e.message || e)}</div>`; }
      b.disabled = false; b.textContent = "Cerca gare";
    };
  });
}

function sheetFonte(f = {}, dopo) {
  const cat = { v: f.categoria || "mtb" };
  openSheet(f.id ? "Modifica pagina" : "Nuova pagina", `
    <form id="f-fonte">
      <div class="field"><label for="fo-url">Indirizzo della pagina</label><input class="input" type="url" id="fo-url" required maxlength="500" placeholder="https://" value="${h(f.url)}"></div>
      <div class="field"><label for="fo-nome">Nome</label><input class="input" id="fo-nome" required maxlength="80" value="${h(f.nome)}" placeholder="Calendario FCI Emilia-Romagna"></div>
      <div class="field"><span class="lbl">Categoria</span>
        <div class="choice" id="fo-cat">${Object.entries(CAT_FONTI).map(([k, c]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${cat.v === k}">${c.ico} ${c.lbl}</button>`).join("")}</div></div>
      <div class="field"><label for="fo-note">Note <span class="opt">(facolt.)</span></label><textarea class="input" id="fo-note" rows="2" maxlength="500" placeholder="Filtrare per regione, aggiornata il lunedì…">${h(f.note)}</textarea></div>
      <div class="error" id="err"></div>
      <button class="btn accent block" id="fo-save">Salva</button>
    </form>`, (root) => {
    const $ = (q) => root.querySelector(q);
    root.querySelectorAll("#fo-cat .chip").forEach((b) => (b.onclick = () => { cat.v = b.dataset.v; root.querySelectorAll("#fo-cat .chip").forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
    $("#fo-url").onchange = () => { if (!$("#fo-nome").value.trim() && /^https?:\/\//i.test($("#fo-url").value)) $("#fo-nome").value = host($("#fo-url").value.trim()); };
    $("#f-fonte").onsubmit = async (e) => {
      e.preventDefault();
      const url = $("#fo-url").value.trim();
      if (!/^https?:\/\//i.test(url)) return ($("#err").textContent = "L'indirizzo deve iniziare con https://");
      $("#fo-save").disabled = true;
      try {
        await prova(() => api.salvaFonte({ ...(f.id ? { id: f.id } : {}), url, nome: $("#fo-nome").value.trim(), categoria: cat.v, note: $("#fo-note").value.trim() || null }), "Pagina salvata");
        closeSheet(); dopo?.();
      } catch { $("#fo-save").disabled = false; }
    };
  });
}

function sheetGara(g = {}) {
  const cat = { v: g.categoria || "mtb" };
  const oggi = new Date(); const def = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}-${String(oggi.getDate()).padStart(2, "0")}`;
  openSheet(g.id ? "Modifica gara" : "Nuova gara", `
    <form id="f-gara">
      <div class="field"><span class="lbl">Categoria</span>
        <div class="choice" id="g-cat">${Object.entries(CAT_GARE).map(([k, c]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${cat.v === k}">${c.ico} ${c.lbl}</button>`).join("")}</div></div>
      <div class="field"><label for="g-nome">Nome della gara</label><input class="input" id="g-nome" required maxlength="120" value="${h(g.nome)}"></div>
      <div class="grid2">
        <div class="field"><label for="g-data">Data</label><input class="input" type="date" id="g-data" required value="${h(g.data || def)}"></div>
        <div class="field"><label for="g-tipo">Tipo <span class="opt">(facolt.)</span></label><input class="input" id="g-tipo" list="g-tipi" maxlength="40" value="${h(g.tipo)}" placeholder="XC, Granfondo…"><datalist id="g-tipi"></datalist></div>
      </div>
      <div class="grid2">
        <div class="field"><label for="g-loc">Località</label><input class="input" id="g-loc" maxlength="80" value="${h(g.localita)}"></div>
        <div class="field"><label for="g-prov">Provincia</label><input class="input" id="g-prov" maxlength="4" value="${h(g.provincia)}" placeholder="RN" autocapitalize="characters"></div>
      </div>
      <div class="field"><label for="g-reg">Regione</label><select class="input" id="g-reg"><option value="">—</option>${REGIONI.map((r) => `<option ${g.regione === r ? "selected" : ""}>${h(r)}</option>`).join("")}</select></div>
      <div class="field"><label for="g-circ">Circuito <span class="opt">(facolt.)</span></label><input class="input" id="g-circ" maxlength="80" value="${h(g.circuito)}" list="g-circs">
        <datalist id="g-circs">${(state.iscr?.circuiti || []).map((c) => `<option value="${h(c.nome)}">`).join("")}</datalist></div>
      <div class="field"><label for="g-link">Link della fonte / iscrizioni</label><input class="input" type="url" id="g-link" placeholder="https://" value="${h(g.link)}"></div>
      <div class="field"><label for="g-note">Note per la squadra <span class="opt">(facolt.)</span></label><textarea class="input" id="g-note" rows="2" maxlength="500" placeholder="Trasferta insieme, ritrovo, quota…">${h(g.note)}</textarea></div>
      <div class="error" id="err"></div>
      <button class="btn accent block" id="g-save">Salva</button>
    </form>`, (root) => {
    const $ = (q) => root.querySelector(q);
    const tipi = () => { $("#g-tipi").innerHTML = TIPI_GARA[cat.v].map((t) => `<option value="${h(t)}">`).join(""); };
    root.querySelectorAll("#g-cat .chip").forEach((b) => (b.onclick = () => { cat.v = b.dataset.v; root.querySelectorAll("#g-cat .chip").forEach((x) => x.setAttribute("aria-pressed", x === b)); tipi(); }));
    tipi();
    $("#f-gara").onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => $(id).value.trim() || null;
      const link = v("#g-link");
      if (link && !/^https?:\/\//i.test(link)) return ($("#err").textContent = "Il link deve iniziare con https://");
      $("#g-save").disabled = true;
      try {
        await prova(() => api.salvaGara({ ...(g.id ? { id: g.id } : {}), categoria: cat.v, nome: v("#g-nome"), data: $("#g-data").value, tipo: v("#g-tipo"),
          localita: v("#g-loc"), provincia: v("#g-prov")?.toUpperCase() || null, regione: v("#g-reg"), circuito: v("#g-circ"), link, note: v("#g-note") }), "Gara salvata");
        closeSheet(); state.gCat = cat.v; renderTab();
      } catch { $("#g-save").disabled = false; }
    };
  });
}

// ---------- PROFILO + ADMIN --------------------------------------------
async function tabProfilo(main) {
  const me = api.me;
  const codice = ls.get("sbb-codice");
  main.innerHTML = `
    <div class="card" style="display:flex;gap:14px;align-items:center">
      <span class="avatar" style="width:56px;height:56px;font-size:20px;margin:0">${h(iniziali(me))}</span>
      <div><h3 style="margin:0">${h(me.nome)} ${h(me.cognome)}</h3>
        <div class="meta">${isSuper() ? '<span class="tag super" style="margin:0">Superadmin</span>' : isAdmin() ? '<span class="tag admin" style="margin:0">Admin</span>' : "Socio"}</div>
        ${!isAdmin() && me.permessi?.length ? `<div class="meta" style="margin-top:4px">Gestisci: ${me.permessi.map((m) => h(MODULI[m] || m)).join(", ")}</div>` : ""}</div>
    </div>
    ${codice ? `<div class="card"><div class="meta">IL TUO CODICE DI ACCESSO</div>
      <div style="font:800 28px/1.2 var(--display);letter-spacing:4px">${h(codice)}</div>
      <p class="hint">Serve per collegare un altro dispositivo o l'app installata sulla Home. Non condividerlo.</p></div>` : ""}
    <div class="card">
      <h3>📲 Installa l'app</h3>
      <p>Aggiungila alla schermata Home: si apre come un'app vera, a schermo intero.</p>
      <button class="btn ghost small" id="b-inst">Come si fa</button>
    </div>
    ${safeUrl(cfg.TELEGRAM_CHANNEL_URL) ? `<div class="card">
      <h3>🔔 Notifiche</h3>
      <p>Uscite e avvisi arrivano sul canale Telegram della squadra: tieni attive le notifiche solo lì.</p>
      <a class="btn accent small" href="${safeUrl(cfg.TELEGRAM_CHANNEL_URL)}" target="_blank" rel="noopener">Apri il canale</a>
    </div>` : ""}
    <div id="admin"></div>
    <div style="text-align:center;margin-top:24px"><button class="link-btn" id="b-esci">Scollega questo dispositivo</button></div>`;
  main.querySelector("#b-inst").onclick = sheetInstalla;
  main.querySelector("#b-esci").onclick = async () => {
    if (!(await dialogo({ testo: "Scollegare questo dispositivo? Per rientrare servirà di nuovo il codice.", ok: "Scollega", pericolo: true }))) return;
    await api.esci(); ls.del("sbb-codice"); location.reload();
  };
  if (isAdmin() || puo("luoghi")) await sezioneAdmin(main.querySelector("#admin"));
}

async function sezioneAdmin(box) {
  const soloLuoghi = !isAdmin();
  const [soci, permessi] = soloLuoghi ? [[], []] : await Promise.all([api.soci(), api.tuttiPermessi ? api.tuttiPermessi().catch(() => null) : null]);
  for (const s of soci) s.permessi = (permessi || []).filter((p) => p.socio_id === s.id).map((p) => p.modulo);
  state.permessiOk = !!permessi;
  const draw = () => {
    if (soloLuoghi) return;
    const q = state.cercaSoci.toLowerCase();
    const lista = soci.filter((s) => !q || `${s.nome} ${s.cognome}`.toLowerCase().includes(q));
    box.querySelector("#soci-list").innerHTML = lista.map((s) => `
      <div class="list-item">
        <span class="avatar" style="margin:0;${s.attivo ? "" : "opacity:.4"}">${h(iniziali(s))}</span>
        <div class="grow"><div class="name">${h(s.cognome)} ${h(s.nome)}
          ${TAG_RUOLO[s.ruolo] || ""}${s.attivo ? "" : '<span class="tag off">disattivo</span>'}</div>
          <div class="meta">${s.n_dispositivi ? `📱 ${s.n_dispositivi} dispositiv${s.n_dispositivi === 1 ? "o" : "i"}` : "⏳ invito non ancora usato"}</div>
          ${s.ruolo === "socio" && s.permessi.length ? `<div class="meta">🔑 ${s.permessi.map((m) => h(MODULI[m] || m)).join(", ")}</div>` : ""}</div>
        <button class="btn ghost small" data-socio="${s.id}">Gestisci</button>
      </div>`).join("") || `<p class="meta">Nessun socio trovato.</p>`;
    box.querySelectorAll("[data-socio]").forEach((b) => (b.onclick = () => sheetSocio(soci.find((s) => s.id === b.dataset.socio))));
  };
  box.innerHTML = (soloLuoghi ? "" : `
    <div class="section-title">Soci · ${soci.length}</div>
    <div class="card">
      <button class="btn accent block" id="b-nuovo">+ Invita un socio</button>
      <input class="search" id="qs" type="search" placeholder="Cerca socio…" value="${h(state.cercaSoci)}" style="margin-top:12px">
      <div id="soci-list"></div>
      <p class="hint">Da <b>Gestisci</b> puoi scegliere cosa può gestire ogni socio (avvisi, divise, iscrizioni…) senza renderlo admin.</p>
    </div>`) + `
    <div class="section-title">Luoghi di partenza · ${state.luoghi.length}</div>
    <div class="card">
      <button class="btn accent block" id="b-luogo" style="margin-bottom:6px">+ Aggiungi un luogo</button>
      ${state.luoghi.map((l) => `
      <div class="list-item"><div class="grow">${h(l.nome)}
          <div class="meta">${l.lat != null ? `📍 ${l.lat.toFixed(4)}, ${l.lon.toFixed(4)}` : "📍 posizione non impostata"}</div></div>
        <button class="btn ghost small" data-pos="${l.id}" aria-label="Posizione">📍</button>
        <button class="btn ghost small" data-ren="${l.id}">Rinomina</button>
        <button class="btn danger small" data-dl="${l.id}">✕</button></div>`).join("")}
      <p class="hint">Anche i soci possono aggiungere un luogo quando propongono un'uscita. Un luogo già usato da qualche uscita non si può eliminare, ma si può rinominare.</p>
    </div>`;
  if (!soloLuoghi) {
    box.querySelector("#qs").oninput = (e) => { state.cercaSoci = e.target.value; draw(); };
    box.querySelector("#b-nuovo").onclick = sheetNuovoSocio;
  }
  box.querySelector("#b-luogo").onclick = async () => {
    const nome = (await dialogo({ testo: "Nome del nuovo luogo di partenza (es. Piazzale Kennedy – Rimini)", input: "", ok: "Aggiungi" }))?.trim();
    if (!nome) return;
    await prova(() => api.aggiungiLuogo(nome), "Luogo aggiunto");
    state.luoghi = await api.luoghi(); renderTab();
  };
  box.querySelectorAll("[data-ren]").forEach((b) => (b.onclick = async () => {
    const l = state.luoghi.find((x) => x.id === Number(b.dataset.ren));
    const nome = await dialogo({ testo: "Nuovo nome del luogo", input: l.nome, ok: "Salva" });
    if (!nome || nome.trim() === l.nome) return;
    await prova(() => api.rinominaLuogo(l.id, nome.trim()), "Rinominato");
    state.luoghi = await api.luoghi(); renderTab();
  }));
  box.querySelectorAll("[data-pos]").forEach((b) => (b.onclick = async () => {
    const l = state.luoghi.find((x) => x.id === Number(b.dataset.pos));
    const attuale = l.lat != null ? `${l.lat}, ${l.lon}` : "";
    const v = await dialogo({ testo: "Posizione del luogo (serve per il meteo). Incolla un link di Google Maps o le coordinate tipo 44.0594, 12.5683. Lascia vuoto per cercarla in automatico dal nome.", input: attuale, ok: "Salva", max: 2000 });
    if (v === null || v === undefined) return;
    let c = v.trim() ? coordDaTesto(v.trim()) : await cercaPerNome(l.nome);
    if (!c) { toast(v.trim() ? "Non riesco a leggere le coordinate" : "Luogo non trovato: incolla un link di Google Maps"); return; }
    await prova(() => api.impostaCoordinateLuogo(l.id, c.lat, c.lon), "Posizione salvata");
    state.luoghi = await api.luoghi(); renderTab();
  }));
  box.querySelectorAll("[data-dl]").forEach((b) => (b.onclick = async () => {
    if (!(await dialogo({ testo: "Eliminare questo luogo?", ok: "Elimina", pericolo: true }))) return;
    await prova(() => api.eliminaLuogo(Number(b.dataset.dl)), "Eliminato");
    state.luoghi = await api.luoghi(); renderTab();
  }));
  draw();
}

function messaggioInvito(nome, codice) {
  return `Ciao ${nome}! 🚴 Ecco il tuo accesso personale all'app ${cfg.NOME_SQUADRA || "Sbubbikers"}:\n👉 ${linkInvito(codice)}\n\nIl tuo codice è ${codice}: conservalo, serve se installi l'app sulla schermata Home o cambi telefono. Non girarlo ad altri, è solo tuo.`;
}

function bloccoInvito(nome, codice) {
  return `<div class="code-box"><span class="meta">CODICE DI ${h(nome.toUpperCase())}</span><strong>${h(codice)}</strong>
    <div class="meta" style="word-break:break-all">${h(linkInvito(codice))}</div></div>
    <div class="grid2" style="margin-top:12px">
      <button class="btn accent" id="b-share">Invia…</button>
      <button class="btn ghost" id="b-copy">Copia messaggio</button>
    </div>`;
}
function attivaInvito(root, nome, codice) {
  const msg = messaggioInvito(nome, codice);
  root.querySelector("#b-share").onclick = () => condividiTesto(msg);
  root.querySelector("#b-copy").onclick = () => navigator.clipboard?.writeText(msg).then(() => toast("Messaggio copiato"));
}

function sheetNuovoSocio() {
  openSheet("Invita un socio", `
    <form id="f-socio">
      <div class="grid2">
        <div class="field"><label for="n">Nome</label><input class="input" id="n" required maxlength="40" autocapitalize="words"></div>
        <div class="field"><label for="c">Cognome</label><input class="input" id="c" required maxlength="40" autocapitalize="words"></div>
      </div>
      <div class="field"><label class="check"><input type="checkbox" id="adm"> È un admin (può pubblicare avvisi e gestire soci)</label></div>
      <button class="btn accent block">Crea invito</button>
    </form>
    <div id="esito"></div>`, (root) => {
    root.querySelector("#f-socio").onsubmit = async (e) => {
      e.preventDefault();
      const nome = root.querySelector("#n").value.trim(), cognome = root.querySelector("#c").value.trim();
      try {
        const r = await prova(() => api.creaSocio(nome, cognome, root.querySelector("#adm").checked), "Invito creato");
        root.querySelector("#f-socio").style.display = "none";
        root.querySelector("#esito").innerHTML = `<p>Invito pronto per <b>${h(nome)} ${h(cognome)}</b>. Mandaglielo in privato (WhatsApp, Telegram…):</p>` + bloccoInvito(nome, r.codice);
        attivaInvito(root, nome, r.codice);
        renderTab();
      } catch {}
    };
  });
}

function sheetSocio(s) {
  openSheet(`${s.nome} ${s.cognome}`, `
    <div id="inv">${s.codice ? bloccoInvito(s.nome, s.codice) : `<p class="meta">Nessun codice attivo.</p>`}</div>
    <div class="section-title">Azioni</div>
    <div class="card">
      <div class="list-item"><div class="grow"><div class="name">Nuovo codice</div><div class="meta">Scollega tutti i suoi dispositivi e genera un nuovo invito (telefono perso, codice girato ad altri…)</div></div>
        <button class="btn ghost small" id="a-reset">Rigenera</button></div>
      ${s.ruolo === "superadmin" ? `<div class="list-item"><div class="grow"><div class="name">Superadmin</div><div class="meta">Ruolo protetto: non si può modificare né disattivare dall'app</div></div></div>` : `
      <div class="list-item"><div class="grow"><div class="name">${s.ruolo === "admin" ? "Togli admin" : "Rendi admin"}</div></div>
        <button class="btn ghost small" id="a-ruolo" ${s.id === api.me.id ? "disabled" : ""}>${s.ruolo === "admin" ? "Togli" : "Promuovi"}</button></div>`}
      <div class="list-item"><div class="grow"><div class="name">${s.attivo ? "Disattiva accesso" : "Riattiva accesso"}</div><div class="meta">Chi lascia la squadra non vede più nulla</div></div>
        <button class="btn ${s.attivo ? "danger" : "ghost"} small" id="a-att" ${s.id === api.me.id || s.ruolo === "superadmin" ? "disabled" : ""}>${s.attivo ? "Disattiva" : "Riattiva"}</button></div>
    </div>
    ${!state.permessiOk ? "" : `<div class="section-title">Cosa può gestire</div>
    <div class="card">${s.ruolo !== "socio" ? `<p class="meta" style="margin:0">${s.ruolo === "superadmin" ? "Il superadmin" : "Un admin"} gestisce già tutto.</p>` : `
      <p class="hint" style="margin-top:0">Spunta le sezioni che ${h(s.nome)} può gestire. Non diventa admin: non vede i codici e non gestisce i soci.</p>
      ${Object.entries(MODULI).map(([k, l]) => `<label class="check perm"><input type="checkbox" data-perm="${k}" ${s.permessi?.includes(k) ? "checked" : ""}> ${h(l)}</label>`).join("")}`}
    </div>`}`, (root) => {
    if (s.codice) attivaInvito(root, s.nome, s.codice);
    root.querySelectorAll("[data-perm]").forEach((c) => (c.onchange = async () => {
      c.disabled = true;
      try {
        await prova(() => api.impostaPermesso(s.id, c.dataset.perm, c.checked), c.checked ? `${s.nome} ora gestisce: ${MODULI[c.dataset.perm]}` : "Permesso tolto");
        s.permessi = c.checked ? [...s.permessi, c.dataset.perm] : s.permessi.filter((m) => m !== c.dataset.perm);
        renderTab();
      } catch { c.checked = !c.checked; }
      c.disabled = false;
    }));
    root.querySelector("#a-reset").onclick = async () => {
      if (!(await dialogo({ testo: `Generare un nuovo codice per ${s.nome}? I suoi dispositivi verranno scollegati.`, ok: "Rigenera", pericolo: true }))) return;
      const cod = await prova(() => api.resetInvito(s.id), "Nuovo codice generato");
      root.querySelector("#inv").innerHTML = bloccoInvito(s.nome, cod);
      attivaInvito(root, s.nome, cod); renderTab();
    };
    if (root.querySelector("#a-ruolo")) root.querySelector("#a-ruolo").onclick = async () => {
      await prova(() => api.aggiornaSocio(s.id, { ruolo: s.ruolo === "admin" ? "socio" : "admin" }), "Ruolo aggiornato");
      closeSheet(); renderTab();
    };
    root.querySelector("#a-att").onclick = async () => {
      if (s.attivo && !(await dialogo({ testo: `Disattivare l'accesso di ${s.nome}?`, ok: "Disattiva", pericolo: true }))) return;
      await prova(() => api.aggiornaSocio(s.id, { attivo: !s.attivo }), s.attivo ? "Accesso disattivato" : "Accesso riattivato");
      closeSheet(); renderTab();
    };
  });
}

function sheetInstalla() {
  openSheet("Installa l'app", `
    ${state.installPrompt ? `<button class="btn accent block" id="b-pr">Installa ora</button><p class="hint" style="text-align:center">oppure segui i passi qui sotto</p>` : ""}
    <div class="card"><h3>🍏 iPhone (Safari)</h3><ol class="steps">
      <li>Apri il link dell'app con <b>Safari</b></li>
      <li>Tocca il pulsante <b>Condividi</b> (quadrato con freccia ↑)</li>
      <li>Scorri e scegli <b>Aggiungi alla schermata Home</b></li>
      <li>Apri l'app dalla nuova icona e inserisci il tuo <b>codice</b></li></ol></div>
    <div class="card"><h3>🤖 Android (Chrome)</h3><ol class="steps">
      <li>Apri il link dell'app con <b>Chrome</b></li>
      <li>Tocca i <b>tre puntini ⋮</b> in alto a destra</li>
      <li>Scegli <b>Installa app</b> (o <i>Aggiungi a schermata Home</i>)</li></ol></div>
    <div class="card"><h3>💻 Computer</h3><p>Chrome o Edge: icona di installazione nella barra degli indirizzi. Oppure usa semplicemente il sito.</p></div>`, (root) => {
    const b = root.querySelector("#b-pr");
    if (b) b.onclick = async () => { state.installPrompt.prompt(); state.installPrompt = null; closeSheet(); };
  });
}
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); state.installPrompt = e; });

// ---------- bottom sheet -----------------------------------------------
function openSheet(titolo, html, onMount) {
  $sheet.innerHTML = `<div class="sheet-backdrop" id="bd"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${h(titolo)}"><div class="grab"></div><h2>${h(titolo)}</h2>${html}</div>`;
  document.body.style.overflow = "hidden";
  $sheet.querySelector("#bd").onclick = closeSheet;
  onMount?.($sheet.querySelector(".sheet"));
}
function closeSheet() { $sheet.innerHTML = ""; document.body.style.overflow = ""; }
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

// ---------- finestra di conferma interna (al posto di confirm/prompt) ----
function dialogo({ testo, input = null, ok = "Conferma", pericolo = false, max = 80 }) {
  return new Promise((resolve) => {
    const d = document.createElement("div");
    d.className = "dlg-wrap";
    d.innerHTML = `<div class="dlg" role="alertdialog" aria-modal="true">
      <p>${h(testo)}</p>
      ${input !== null ? `<input class="input" id="dlg-in" value="${h(input)}" maxlength="${max}">` : ""}
      <div class="grid2" style="margin-top:14px">
        <button class="btn ghost" data-r="0">Indietro</button>
        <button class="btn ${pericolo ? "danger-fill" : "accent"}" data-r="1">${h(ok)}</button>
      </div></div>`;
    document.body.appendChild(d);
    const fine = (v) => { d.remove(); resolve(v); };
    d.querySelector('[data-r="0"]').onclick = () => fine(input !== null ? null : false);
    d.querySelector('[data-r="1"]').onclick = () => fine(input !== null ? d.querySelector("#dlg-in").value : true);
    d.onclick = (e) => { if (e.target === d) fine(input !== null ? null : false); };
    (d.querySelector("#dlg-in") || d.querySelector('[data-r="1"]')).focus();
  });
}
async function condividiTesto(testo) {
  try { if (navigator.share) { await navigator.share({ text: testo }); return; } } catch (e) { if (e?.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(testo); toast("Copiato: incollalo in WhatsApp o Telegram"); }
  catch { toast("Copia non riuscita"); }
}


// ---------- service worker (app installabile / offline) ----------------
// Aggiornamenti automatici: quando esce una nuova versione l'app si ricarica da sola
if ("serviceWorker" in navigator && location.protocol === "https:") {
  const aveva = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    const controlla = () => reg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => { if (!document.hidden) controlla(); });
    setInterval(controlla, 30 * 60 * 1000);
  }).catch(() => {});
  let ricaricato = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!aveva || ricaricato || $sheet.innerHTML) return; // non interrompere chi sta compilando un modulo
    ricaricato = true; location.reload();
  });
}

start().catch((e) => {
  console.error(e);
  $app.innerHTML = `<div class="empty"><div class="big">⚠️</div><p>Impossibile avviare l'app.<br>${h(e.message)}</p></div>`;
});
