-- =====================================================================
--  Sondaggi e adesioni (cene, viaggi, scelte, votazioni).
--  Li creano gli admin; i soci rispondono; gli admin esportano i risultati.
--  Eseguire una volta nel SQL Editor.
-- =====================================================================
create table if not exists public.sondaggi (
  id                uuid primary key default gen_random_uuid(),
  titolo            text not null check (length(titolo) between 1 and 120),
  descrizione       text check (descrizione is null or length(descrizione) <= 2000),
  tipo              text not null default 'scelta' check (tipo in ('adesione','scelta')),
  multipla          boolean not null default false,          -- si possono scegliere più opzioni
  chiede_quantita   boolean not null default false,          -- es. "quante persone?"
  etichetta_quantita text check (etichetta_quantita is null or length(etichetta_quantita) <= 80),
  chiede_note       boolean not null default false,          -- es. "allergie, menù…"
  etichetta_note    text check (etichetta_note is null or length(etichetta_note) <= 80),
  visibilita        text not null default 'pubblico' check (visibilita in ('pubblico','admin','segreto')),
  -- pubblico: tutti vedono chi ha risposto cosa · admin: i soci vedono solo i totali,
  -- gli admin anche i nomi · segreto: nessuno vede i nomi, solo i totali
  scadenza          timestamptz,
  chiuso            boolean not null default false,
  creato_da         uuid references public.soci(id) on delete set null,
  created_at        timestamptz not null default now()
);

create table if not exists public.sondaggi_opzioni (
  id           uuid primary key default gen_random_uuid(),
  sondaggio_id uuid not null references public.sondaggi(id) on delete cascade,
  testo        text not null check (length(testo) between 1 and 120),
  ordine       int not null default 0,
  -- per le adesioni: l'opzione conta nel totale persone (es. "Ci sono" sì, "Non vengo" no)
  conta        boolean not null default true
);
create index if not exists sondaggi_opzioni_s on public.sondaggi_opzioni(sondaggio_id, ordine);

create table if not exists public.sondaggi_risposte (
  sondaggio_id uuid not null references public.sondaggi(id) on delete cascade,
  socio_id     uuid not null references public.soci(id) on delete cascade,
  opzioni      uuid[] not null,
  quantita     int check (quantita is null or quantita between 0 and 99),
  note         text check (note is null or length(note) <= 300),
  updated_at   timestamptz not null default now(),
  primary key (sondaggio_id, socio_id)
);

alter table public.sondaggi enable row level security;
alter table public.sondaggi_opzioni enable row level security;
alter table public.sondaggi_risposte enable row level security;

drop policy if exists sond_sel on public.sondaggi;
drop policy if exists sond_adm on public.sondaggi;
create policy sond_sel on public.sondaggi for select using (public.socio_corrente() is not null);
create policy sond_adm on public.sondaggi for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists sopz_sel on public.sondaggi_opzioni;
drop policy if exists sopz_adm on public.sondaggi_opzioni;
create policy sopz_sel on public.sondaggi_opzioni for select using (public.socio_corrente() is not null);
create policy sopz_adm on public.sondaggi_opzioni for all using (public.is_admin()) with check (public.is_admin());

-- Le risposte con il nome: la propria sempre; le altre secondo la visibilità del sondaggio.
-- Si scrive solo tramite le funzioni vota_sondaggio / ritira_voto_sondaggio.
drop policy if exists sris_sel on public.sondaggi_risposte;
create policy sris_sel on public.sondaggi_risposte for select using (
  socio_id = public.socio_corrente()
  or exists (select 1 from public.sondaggi s where s.id = sondaggio_id and (
       (s.visibilita = 'pubblico' and public.socio_corrente() is not null)
    or (s.visibilita = 'admin' and public.is_admin()))));

revoke all on public.sondaggi, public.sondaggi_opzioni, public.sondaggi_risposte from anon;
grant select, insert, update, delete on public.sondaggi, public.sondaggi_opzioni to authenticated;
grant select on public.sondaggi_risposte to authenticated;
revoke insert, update, delete on public.sondaggi_risposte from authenticated;

-- ---------- votare --------------------------------------------------------
create or replace function public.vota_sondaggio(p_sondaggio uuid, p_opzioni uuid[], p_quantita int default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_socio uuid := public.socio_corrente(); v_s public.sondaggi; v_n int;
begin
  if v_socio is null then raise exception 'Accesso non valido'; end if;
  select * into v_s from public.sondaggi where id = p_sondaggio;
  if not found then raise exception 'Sondaggio non trovato'; end if;
  if v_s.chiuso or (v_s.scadenza is not null and v_s.scadenza < now()) then raise exception 'Il sondaggio è chiuso'; end if;
  p_opzioni := array(select distinct unnest(coalesce(p_opzioni, '{}')));
  v_n := coalesce(array_length(p_opzioni, 1), 0);
  if v_n = 0 then raise exception 'Scegli almeno un''opzione'; end if;
  if not v_s.multipla and v_n > 1 then raise exception 'Si può scegliere una sola opzione'; end if;
  if (select count(*) from public.sondaggi_opzioni where sondaggio_id = p_sondaggio and id = any(p_opzioni)) <> v_n then
    raise exception 'Opzione non valida';
  end if;
  if not v_s.chiede_quantita then p_quantita := null;
  elsif p_quantita is null or p_quantita < 0 or p_quantita > 99 then raise exception 'Numero non valido';
  end if;
  p_note := case when v_s.chiede_note then nullif(left(trim(coalesce(p_note, '')), 300), '') end;
  insert into public.sondaggi_risposte (sondaggio_id, socio_id, opzioni, quantita, note, updated_at)
  values (p_sondaggio, v_socio, p_opzioni, p_quantita, p_note, now())
  on conflict (sondaggio_id, socio_id) do update
    set opzioni = excluded.opzioni, quantita = excluded.quantita, note = excluded.note, updated_at = now();
end $$;

create or replace function public.ritira_voto_sondaggio(p_sondaggio uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_socio uuid := public.socio_corrente(); v_s public.sondaggi;
begin
  if v_socio is null then raise exception 'Accesso non valido'; end if;
  select * into v_s from public.sondaggi where id = p_sondaggio;
  if not found then return; end if;
  if v_s.chiuso or (v_s.scadenza is not null and v_s.scadenza < now()) then raise exception 'Il sondaggio è chiuso'; end if;
  delete from public.sondaggi_risposte where sondaggio_id = p_sondaggio and socio_id = v_socio;
end $$;

-- Totali (senza nomi), visibili a tutti i soci per qualsiasi sondaggio
create or replace function public.totali_sondaggi()
returns table (sondaggio_id uuid, opzione_id uuid, voti int, quantita int, votanti int)
language sql stable security definer set search_path = public as $$
  select r.sondaggio_id, o.id, count(*)::int, coalesce(sum(r.quantita), 0)::int,
         (select count(*)::int from public.sondaggi_risposte r2 where r2.sondaggio_id = r.sondaggio_id)
  from public.sondaggi_risposte r
  join public.sondaggi_opzioni o on o.sondaggio_id = r.sondaggio_id and o.id = any(r.opzioni)
  where public.socio_corrente() is not null
  group by r.sondaggio_id, o.id
$$;

revoke execute on function public.vota_sondaggio(uuid, uuid[], int, text) from public, anon;
revoke execute on function public.ritira_voto_sondaggio(uuid) from public, anon;
revoke execute on function public.totali_sondaggi() from public, anon;
grant execute on function public.vota_sondaggio(uuid, uuid[], int, text) to authenticated;
grant execute on function public.ritira_voto_sondaggio(uuid) to authenticated;
grant execute on function public.totali_sondaggi() to authenticated;
