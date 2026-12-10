-- =====================================================================
--  1) PERMESSI PER MODULO: l'admin sceglie quali soci gestiscono cosa
--     (avvisi, sondaggi, convenzioni, divise, gare, iscrizioni, luoghi).
--     Gli admin e il superadmin continuano a poter fare tutto.
--  2) RICHIESTE DI ISCRIZIONE alle gare e ai circuiti, con scaglioni di
--     quota, dati per il bonifico e promemoria per chi le gestisce.
--  Eseguire UNA volta nel SQL Editor (si può rieseguire senza danni).
-- =====================================================================

-- ---------- 1. PERMESSI --------------------------------------------------
create table if not exists public.permessi (
  socio_id      uuid not null references public.soci(id) on delete cascade,
  modulo        text not null check (modulo in ('avvisi','sondaggi','convenzioni','divise','gare','iscrizioni','luoghi')),
  assegnato_da  uuid references public.soci(id) on delete set null,
  created_at    timestamptz not null default now(),
  primary key (socio_id, modulo)
);
alter table public.permessi enable row level security;
drop policy if exists perm_sel on public.permessi;
drop policy if exists perm_adm on public.permessi;
create policy perm_sel on public.permessi for select using (socio_id = public.socio_corrente() or public.is_admin());
create policy perm_adm on public.permessi for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.permessi from anon;
grant select, insert, delete on public.permessi to authenticated;

-- true se chi usa l'app può gestire quel modulo (admin e superadmin sempre)
create or replace function public.puo(p_modulo text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.dispositivi d
      join public.soci s on s.id = d.socio_id
      join public.permessi p on p.socio_id = s.id
    where d.user_id = auth.uid() and s.attivo and p.modulo = p_modulo)
$$;
revoke execute on function public.puo(text) from public, anon;
grant execute on function public.puo(text) to authenticated;

-- Avvisi
drop policy if exists avvisi_adm on public.avvisi;
create policy avvisi_adm on public.avvisi for all using (public.puo('avvisi')) with check (public.puo('avvisi'));
-- Convenzioni
drop policy if exists conv_adm on public.convenzioni;
create policy conv_adm on public.convenzioni for all using (public.puo('convenzioni')) with check (public.puo('convenzioni'));
-- Gare (calendario)
drop policy if exists gare_adm on public.gare;
create policy gare_adm on public.gare for all using (public.puo('gare')) with check (public.puo('gare'));
-- Luoghi
drop policy if exists luoghi_upd on public.luoghi;
drop policy if exists luoghi_del on public.luoghi;
create policy luoghi_upd on public.luoghi for update using (public.puo('luoghi')) with check (public.puo('luoghi'));
create policy luoghi_del on public.luoghi for delete using (public.puo('luoghi'));
create or replace function public.imposta_coordinate_luogo(p_id int, p_lat double precision, p_lon double precision)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.socio_corrente() is null then raise exception 'Accesso non valido'; end if;
  if (p_lat is null) <> (p_lon is null) then raise exception 'Coordinate non valide'; end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lon not between -180 and 180) then
    raise exception 'Coordinate non valide';
  end if;
  if public.puo('luoghi') then
    update public.luoghi set lat = p_lat, lon = p_lon where id = p_id;
  elsif p_lat is not null then
    update public.luoghi set lat = p_lat, lon = p_lon where id = p_id and lat is null;
  end if;
end $$;

-- Sondaggi
drop policy if exists sond_adm on public.sondaggi;
drop policy if exists sopz_adm on public.sondaggi_opzioni;
drop policy if exists sris_sel on public.sondaggi_risposte;
create policy sond_adm on public.sondaggi for all using (public.puo('sondaggi')) with check (public.puo('sondaggi'));
create policy sopz_adm on public.sondaggi_opzioni for all using (public.puo('sondaggi')) with check (public.puo('sondaggi'));
create policy sris_sel on public.sondaggi_risposte for select using (
  socio_id = public.socio_corrente()
  or exists (select 1 from public.sondaggi s where s.id = sondaggio_id and (
       (s.visibilita = 'pubblico' and public.socio_corrente() is not null)
    or (s.visibilita = 'admin' and public.puo('sondaggi')))));

-- Divise
drop policy if exists capi_adm on public.capi;
drop policy if exists taglie_adm on public.capi_taglie;
drop policy if exists pren_sel on public.prenotazioni;
drop policy if exists pren_upd on public.prenotazioni;
drop policy if exists pren_del on public.prenotazioni;
create policy capi_adm on public.capi for all using (public.puo('divise')) with check (public.puo('divise'));
create policy taglie_adm on public.capi_taglie for all using (public.puo('divise')) with check (public.puo('divise'));
create policy pren_sel on public.prenotazioni for select using (socio_id = public.socio_corrente() or public.puo('divise'));
create policy pren_upd on public.prenotazioni for update using (public.puo('divise')) with check (public.puo('divise'));
create policy pren_del on public.prenotazioni for delete using (public.puo('divise') and stato = 'annullata');

alter table public.prenotazioni add column if not exists annullata_at timestamptz;
alter table public.prenotazioni add column if not exists annullata_da uuid references public.soci(id) on delete set null;
create or replace function public.annulla_prenotazione(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_p public.prenotazioni;
begin
  select * into v_p from public.prenotazioni where id = p_id for update;
  if not found then raise exception 'Prenotazione inesistente'; end if;
  if v_p.stato = 'annullata' then return; end if;
  if not public.puo('divise') then
    if v_p.socio_id is distinct from public.socio_corrente() then raise exception 'Permesso negato'; end if;
    if v_p.stato = 'consegnata' then raise exception 'Capo già consegnato: contatta un admin'; end if;
  end if;
  if v_p.scalato and v_p.stato <> 'consegnata' then
    update public.capi_taglie set disp = coalesce(disp, 0) + v_p.qta where capo_id = v_p.capo_id and taglia = v_p.taglia;
  end if;
  update public.prenotazioni
     set stato = 'annullata', annullata_at = now(), annullata_da = public.socio_corrente()
   where id = p_id;
end $$;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute 'drop policy if exists divise_foto_ins on storage.objects';
    execute 'drop policy if exists divise_foto_upd on storage.objects';
    execute 'drop policy if exists divise_foto_del on storage.objects';
    execute $p$create policy divise_foto_ins on storage.objects for insert to authenticated
      with check (bucket_id = 'divise' and public.puo('divise'))$p$;
    execute $p$create policy divise_foto_upd on storage.objects for update to authenticated
      using (bucket_id = 'divise' and public.puo('divise'))$p$;
    execute $p$create policy divise_foto_del on storage.objects for delete to authenticated
      using (bucket_id = 'divise' and public.puo('divise'))$p$;
  end if;
end $$;

-- ---------- 2. IMPOSTAZIONI (IBAN, margine, testo di conferma) -----------
create table if not exists public.impostazioni (
  chiave  text primary key,
  valore  text not null check (length(valore) <= 2000)
);
alter table public.impostazioni enable row level security;
drop policy if exists imp_sel on public.impostazioni;
drop policy if exists imp_upd on public.impostazioni;
create policy imp_sel on public.impostazioni for select using (public.socio_corrente() is not null);
-- IBAN e testi li cambia SOLO il superadmin (protezione contro la truffa del cambio IBAN)
create policy imp_upd on public.impostazioni for update using (public.is_superadmin()) with check (public.is_superadmin());
revoke all on public.impostazioni from anon;
grant select on public.impostazioni to authenticated;
grant update (valore) on public.impostazioni to authenticated;

insert into public.impostazioni (chiave, valore) values
  ('iban', 'IT76Z0885224200030010058737'),
  ('intestatario', 'ASD Sbubbikers'),
  ('margine_giorni', '2'),
  ('testo_conferma_iscrizione', 'Confermo di richiedere l''iscrizione a questo evento. Sarà mio obbligo annullare la richiesta in caso di problemi e provvederò al pagamento della quota dovuta mediante bonifico.')
on conflict (chiave) do nothing;

-- ---------- 3. CIRCUITI E SCAGLIONI DI QUOTA ------------------------------
create table if not exists public.circuiti (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null unique check (length(nome) between 1 and 80),
  categoria  text check (categoria is null or categoria in ('strada','mtb','gravel')),
  stagione   text check (stagione is null or length(stagione) <= 20),
  link       text check (link is null or link ~* '^https?://'),
  note       text check (note is null or length(note) <= 500),
  attivo     boolean not null default true,
  created_at timestamptz not null default now()
);

-- Scaglioni: "entro il 28/02 → 35 €", "entro il 15/03 → 45 €", "sul posto (scadenza vuota) → 55 €"
create table if not exists public.quote_iscrizione (
  id          uuid primary key default gen_random_uuid(),
  gara_id     uuid references public.gare(id) on delete cascade,
  circuito_id uuid references public.circuiti(id) on delete cascade,
  scadenza    date,                                  -- null = ultimo scaglione / sul posto
  importo     numeric(8,2) not null check (importo >= 0 and importo < 10000),
  check ((gara_id is null) <> (circuito_id is null))
);
create index if not exists quote_gara_idx on public.quote_iscrizione (gara_id);
create index if not exists quote_circ_idx on public.quote_iscrizione (circuito_id);

alter table public.circuiti enable row level security;
alter table public.quote_iscrizione enable row level security;
drop policy if exists circ_sel on public.circuiti;
drop policy if exists circ_adm on public.circuiti;
drop policy if exists quote_sel on public.quote_iscrizione;
drop policy if exists quote_adm on public.quote_iscrizione;
create policy circ_sel on public.circuiti for select using (public.socio_corrente() is not null);
create policy circ_adm on public.circuiti for all using (public.puo('gare') or public.puo('iscrizioni')) with check (public.puo('gare') or public.puo('iscrizioni'));
create policy quote_sel on public.quote_iscrizione for select using (public.socio_corrente() is not null);
create policy quote_adm on public.quote_iscrizione for all using (public.puo('gare') or public.puo('iscrizioni')) with check (public.puo('gare') or public.puo('iscrizioni'));
revoke all on public.circuiti, public.quote_iscrizione from anon;
grant select, insert, update, delete on public.circuiti, public.quote_iscrizione to authenticated;

-- ---------- 4. RICHIESTE DI ISCRIZIONE ------------------------------------
create table if not exists public.richieste_iscrizione (
  id                     uuid primary key default gen_random_uuid(),
  socio_id               uuid not null references public.soci(id) on delete cascade,
  gara_id                uuid references public.gare(id) on delete cascade,
  circuito_id            uuid references public.circuiti(id) on delete cascade,
  stato                  text not null default 'richiesta' check (stato in ('richiesta','iscritto','rifiutata','annullata')),
  quota_prevista         numeric(8,2),          -- scaglione valido al momento della richiesta
  scadenza_prevista      date,                  -- entro quando va fatta l'iscrizione per quella quota
  nota_socio             text check (nota_socio is null or length(nota_socio) <= 300),
  importo                numeric(8,2) check (importo is null or (importo > 0 and importo < 10000)),  -- da bonificare, spese comprese
  spese                  numeric(8,2) check (spese is null or (spese >= 0 and spese < 10000)),
  pagato                 boolean not null default false,
  bonifico_dichiarato_at timestamptz,           -- il socio ha toccato "Ho fatto il bonifico"
  annullamento_richiesto boolean not null default false,
  nota_admin             text check (nota_admin is null or length(nota_admin) <= 300),
  gestita_da             uuid references public.soci(id) on delete set null,
  gestita_at             timestamptz,
  annullata_da           uuid references public.soci(id) on delete set null,
  annullata_at           timestamptz,
  created_at             timestamptz not null default now(),
  check ((gara_id is null) <> (circuito_id is null)),
  check (stato <> 'iscritto' or importo is not null)
);
create index if not exists rich_socio_idx on public.richieste_iscrizione (socio_id);
-- una sola richiesta attiva per socio e per evento
create unique index if not exists rich_attiva_gara on public.richieste_iscrizione (socio_id, gara_id)
  where gara_id is not null and stato in ('richiesta','iscritto');
create unique index if not exists rich_attiva_circ on public.richieste_iscrizione (socio_id, circuito_id)
  where circuito_id is not null and stato in ('richiesta','iscritto');

alter table public.richieste_iscrizione enable row level security;
drop policy if exists rich_sel on public.richieste_iscrizione;
drop policy if exists rich_upd on public.richieste_iscrizione;
drop policy if exists rich_del on public.richieste_iscrizione;
create policy rich_sel on public.richieste_iscrizione for select using (socio_id = public.socio_corrente() or public.puo('iscrizioni'));
create policy rich_upd on public.richieste_iscrizione for update using (public.puo('iscrizioni')) with check (public.puo('iscrizioni'));
create policy rich_del on public.richieste_iscrizione for delete using (public.puo('iscrizioni') and stato in ('annullata','rifiutata'));
revoke all on public.richieste_iscrizione from anon, authenticated;
grant select, delete on public.richieste_iscrizione to authenticated;
grant update (stato, importo, spese, pagato, annullamento_richiesto, nota_admin) on public.richieste_iscrizione to authenticated;

-- chi ha gestito / annullato e quando: lo scrive il database, non l'app
create or replace function public.richieste_traccia()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.stato is distinct from old.stato then
    if new.stato in ('iscritto','rifiutata') then
      new.gestita_da := public.socio_corrente(); new.gestita_at := now();
    elsif new.stato = 'annullata' then
      new.annullata_da := public.socio_corrente(); new.annullata_at := now(); new.annullamento_richiesto := false;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists richieste_traccia on public.richieste_iscrizione;
create trigger richieste_traccia before update on public.richieste_iscrizione
  for each row execute function public.richieste_traccia();

-- Scaglione valido oggi per chi chiede adesso (tiene conto del margine di giorni)
create or replace function public.scaglione_corrente(p_gara uuid, p_circuito uuid)
returns table (importo numeric, scadenza date)
language sql stable security definer set search_path = public as $$
  select q.importo, q.scadenza from public.quote_iscrizione q
  where (q.gara_id = p_gara or q.circuito_id = p_circuito)
    and (q.scadenza is null or q.scadenza - coalesce((select valore::int from public.impostazioni where chiave = 'margine_giorni'), 2) >= current_date)
  order by q.scadenza nulls last
  limit 1
$$;

-- Il socio chiede l'iscrizione (serve la spunta di conferma)
create or replace function public.richiedi_iscrizione(p_gara uuid, p_circuito uuid, p_accetto boolean, p_nota text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_socio uuid := public.socio_corrente(); v_data date; v_imp numeric; v_scad date; v_trovato boolean; v_ha_quote boolean; v_id uuid;
begin
  if v_socio is null then raise exception 'Accesso non valido'; end if;
  if coalesce(p_accetto, false) is false then raise exception 'Devi confermare con la spunta'; end if;
  if (p_gara is null) = (p_circuito is null) then raise exception 'Evento non valido'; end if;
  if p_gara is not null then
    select data into v_data from public.gare where id = p_gara;
    if not found then raise exception 'Gara non trovata'; end if;
    if v_data < current_date then raise exception 'La gara è già passata'; end if;
  elsif not exists (select 1 from public.circuiti where id = p_circuito and attivo) then
    raise exception 'Circuito non trovato';
  end if;
  select exists (select 1 from public.quote_iscrizione where gara_id = p_gara or circuito_id = p_circuito) into v_ha_quote;
  select s.importo, s.scadenza, true into v_imp, v_scad, v_trovato from public.scaglione_corrente(p_gara, p_circuito) s;
  if v_ha_quote and v_trovato is null then
    raise exception 'Le iscrizioni tramite la squadra sono chiuse per questo evento';
  end if;
  begin
    insert into public.richieste_iscrizione (socio_id, gara_id, circuito_id, quota_prevista, scadenza_prevista, nota_socio)
    values (v_socio, p_gara, p_circuito, v_imp, v_scad, nullif(left(trim(coalesce(p_nota, '')), 300), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Hai già una richiesta attiva per questo evento';
  end;
  return v_id;
end $$;

-- Il socio annulla: subito se non è ancora iscritto, altrimenti chiede l'annullamento a chi gestisce
create or replace function public.annulla_richiesta_iscrizione(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_r public.richieste_iscrizione;
begin
  select * into v_r from public.richieste_iscrizione where id = p_id for update;
  if not found then raise exception 'Richiesta non trovata'; end if;
  if v_r.socio_id is distinct from public.socio_corrente() then raise exception 'Permesso negato'; end if;
  if v_r.stato = 'richiesta' then
    update public.richieste_iscrizione set stato = 'annullata', annullata_da = v_r.socio_id, annullata_at = now() where id = p_id;
    return 'annullata';
  elsif v_r.stato = 'iscritto' then
    update public.richieste_iscrizione set annullamento_richiesto = true where id = p_id;
    return 'richiesto';
  end if;
  return v_r.stato;
end $$;

-- Il socio segnala di aver fatto il bonifico
create or replace function public.segnala_bonifico(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.richieste_iscrizione set bonifico_dichiarato_at = now()
   where id = p_id and socio_id = public.socio_corrente() and stato = 'iscritto';
  if not found then raise exception 'Richiesta non trovata'; end if;
end $$;

-- Quanti Sbubbikers sono iscritti / hanno chiesto, per ogni evento (senza nomi)
create or replace function public.conteggio_iscrizioni()
returns table (gara_id uuid, circuito_id uuid, iscritti int, richieste int)
language sql stable security definer set search_path = public as $$
  select r.gara_id, r.circuito_id,
         count(*) filter (where r.stato = 'iscritto')::int,
         count(*) filter (where r.stato = 'richiesta')::int
  from public.richieste_iscrizione r
  where public.socio_corrente() is not null and r.stato in ('richiesta','iscritto')
  group by r.gara_id, r.circuito_id
$$;

-- ---------- 5. PROMEMORIA NEL CALENDARIO DEL TELEFONO ---------------------
-- Ogni gestore ha un link segreto personale (feed iCal) letto dalla funzione "iscrizioni-calendario"
create table if not exists public.calendario_token (
  socio_id   uuid primary key references public.soci(id) on delete cascade,
  token      text not null unique,
  created_at timestamptz not null default now()
);
alter table public.calendario_token enable row level security;
revoke all on public.calendario_token from anon, authenticated;   -- solo tramite la funzione qui sotto

create or replace function public.mio_link_calendario(p_rigenera boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare v_socio uuid := public.socio_corrente(); v_tok text;
begin
  if v_socio is null or not public.puo('iscrizioni') then raise exception 'Permesso negato'; end if;
  if p_rigenera then delete from public.calendario_token where socio_id = v_socio; end if;
  select token into v_tok from public.calendario_token where socio_id = v_socio;
  if v_tok is null then
    v_tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    insert into public.calendario_token (socio_id, token) values (v_socio, v_tok);
  end if;
  return v_tok;
end $$;

revoke execute on function public.scaglione_corrente(uuid, uuid) from public, anon;
revoke execute on function public.richiedi_iscrizione(uuid, uuid, boolean, text) from public, anon;
revoke execute on function public.annulla_richiesta_iscrizione(uuid) from public, anon;
revoke execute on function public.segnala_bonifico(uuid) from public, anon;
revoke execute on function public.conteggio_iscrizioni() from public, anon;
revoke execute on function public.mio_link_calendario(boolean) from public, anon;
grant execute on function public.scaglione_corrente(uuid, uuid) to authenticated;
grant execute on function public.richiedi_iscrizione(uuid, uuid, boolean, text) to authenticated;
grant execute on function public.annulla_richiesta_iscrizione(uuid) to authenticated;
grant execute on function public.segnala_bonifico(uuid) to authenticated;
grant execute on function public.conteggio_iscrizioni() to authenticated;
grant execute on function public.mio_link_calendario(boolean) to authenticated;

-- la funzione "iscrizioni-calendario" legge con la chiave di servizio
grant select on public.calendario_token, public.richieste_iscrizione, public.gare, public.circuiti,
  public.quote_iscrizione, public.soci, public.permessi to service_role;
