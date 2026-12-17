-- Pulido operativo 1-3:
-- 1. Estados reales de celda (vacaciones, cumpleanos, paseo, permiso, oficina, tejedora, otro_local, pendiente) + crédito de jornada (creditH).
-- 2. Turnos partidos / múltiples franjas por día sin bloqueos artificiales y operación atómica set_person_days.
-- 3. Duraciones de contrato con medias horas (ej. 4.5 h, 3 h, 10 h).
-- 4. Evento global de local en un día (day_event, ej. PASEO), importación semanal desde Excel (import_week) y copy_week limpio.
-- 5. Archivar empleados inactivos (active: false), reordenar nómina (reorder_people) y guardar lotes de secciones (batch_sections).

create or replace function tl.shift_kind(t jsonb)
returns text language sql immutable set search_path = '' as $$
 select coalesce(
  nullif(t->>'kind', ''),
  case when coalesce((t->>'pending')::boolean, false) then 'pendiente' else 'shift' end
 )
$$;

create or replace function tl.is_day_status(t jsonb)
returns boolean language sql immutable set search_path = '' as $$
 select coalesce((t->>'pending')::boolean, false)
  or (
   tl.shift_kind(t) in ('pendiente', 'vacaciones', 'cumpleanos', 'paseo', 'permiso', 'oficina', 'tejedora', 'otro_local')
   and coalesce((t->>'a')::numeric, 0) >= coalesce((t->>'b')::numeric, 0)
  )
$$;

create or replace function tl.shift_hours(t jsonb, contract text default 'PT')
returns numeric language sql immutable set search_path = '' as $$
 select case
  when coalesce((t->>'a')::numeric, 0) < coalesce((t->>'b')::numeric, 0)
   then (t->>'b')::numeric - (t->>'a')::numeric
  when tl.shift_kind(t) in ('vacaciones', 'cumpleanos', 'paseo', 'permiso', 'oficina', 'tejedora', 'otro_local')
   then coalesce(
    (t->>'creditH')::numeric,
    case contract when 'FT' then 8 when '75' then 6 else 4 end
   )
  else 0
 end
$$;

create or replace function tl.can_assign_manual(s jsonb, pid text, t jsonb)
returns boolean language sql stable set search_path = '' as $$
 with person as (select p from jsonb_array_elements(s->'people') p where p->>'id' = pid),
 assigned as (select x from jsonb_array_elements(s->'shifts') x where x->>'p' = pid and x->>'id' <> coalesce(t->>'id', '')),
 st as (select tl.shift_kind(t) k, tl.is_day_status(t) is_status)
 select coalesce((
  select (
    st.is_status
    or st.k in ('otro_local', 'oficina', 'tejedora', 'paseo', 'vacaciones', 'cumpleanos', 'permiso')
    or (p->'skills') ? (t->>'sec')
   )
   and (
    (st.is_status and coalesce((t->>'a')::numeric, 0) = 0 and coalesce((t->>'b')::numeric, 0) = 0)
    or (not st.is_status and (t->>'a')::numeric >= 0 and (t->>'b')::numeric <= 24 and (t->>'a')::numeric < (t->>'b')::numeric)
   )
   and (
    st.k in ('vacaciones', 'cumpleanos', 'paseo', 'permiso')
    or not exists(
     select 1 from jsonb_array_elements(coalesce(s->'time_off', '[]'::jsonb)) leave_day
     where leave_day->>'p' = pid and (leave_day->>'d')::int = (t->>'d')::int
       and (
        not (leave_day ? 'a')
        or (not st.is_status and (leave_day->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (leave_day->>'b')::numeric)
       )
    )
   )
   and not exists(
    select 1 from assigned
    where (x->>'d')::int = (t->>'d')::int
      and (
       st.is_status
       or tl.is_day_status(x)
       or ((x->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (x->>'b')::numeric)
      )
   )
  from person, st
 ), false)
$$;

create or replace function tl.no_fixed_conflict(s jsonb, pid text, t jsonb)
returns boolean language sql stable set search_path = '' as $$
 with is_st as (select tl.is_day_status(t) status)
 select not exists(
  select 1 from jsonb_array_elements(coalesce(s->'classes', '[]'::jsonb)) c, is_st
  where c->>'p' = pid and (c->>'d')::int = (t->>'d')::int
    and (
     (is_st.status and (c->>'a')::numeric <= 0 and (c->>'b')::numeric >= 24)
     or (not is_st.status and (c->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (c->>'b')::numeric)
    )
 )
 and not exists(
  select 1
  from jsonb_array_elements(coalesce(s->'requests', '[]'::jsonb)) req
  join lateral jsonb_array_elements(coalesce(s->'shifts', '[]'::jsonb)) y on y->>'id' = req->>'id'
  cross join is_st
  where req->>'owner' = pid and req->>'state' = 'accepted' and (y->>'d')::int = (t->>'d')::int
    and (
     is_st.status
     or tl.is_day_status(y)
     or ((y->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (y->>'b')::numeric)
    )
 )
$$;

create or replace function tl.fits(s jsonb, pid text, t jsonb)
returns boolean language sql stable set search_path = '' as $$
 with person as (select p from jsonb_array_elements(s->'people') p where p->>'id' = pid),
 rules as (select s->'rules'->(p->>'contract') r, p from person),
 assigned as (select x from jsonb_array_elements(s->'shifts') x where x->>'p' = pid and x->>'id' <> coalesce(t->>'id', '')),
 week as (select x from assigned union all select t),
 totals as (
  select
   coalesce(sum(tl.shift_hours(x, person.p->>'contract')), 0) h,
   count(distinct (x->>'d')::int) d
  from week, person
 )
 select coalesce((
  select coalesce((p->>'active')::boolean, true)
   and tl.shift_kind(t) = 'shift'
   and not tl.is_day_status(t)
   and tl.can_assign_manual(s, pid, t)
   and tl.no_fixed_conflict(s, pid, t)
   and totals.h <= (r->>'maxH')::numeric
   and totals.d <= (r->>'maxD')::int
   and (r->'lengths') @> jsonb_build_array((t->>'b')::numeric - (t->>'a')::numeric)
  from rules, totals
 ), false)
$$;

create or replace function public.tl_worker_directory()
returns jsonb language sql security definer set search_path = '' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id', p->>'id', 'name', p->>'name') order by p->>'name'), '[]'::jsonb)
 from tl.workspace w
 join tl.rooms r on r.id = w.room_id
 cross join lateral jsonb_array_elements(r.data->'people') p
 join tl.employee_pins pin on pin.room_id = r.id and pin.person_id = p->>'id' and pin.active
 where coalesce((p->>'active')::boolean, true)
$$;

create or replace function public.tl_worker_login(person text, pin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid; credential tl.employee_pins; ipkey text; personkey text; n int; v_bucket timestamptz; session_token text;
begin
 select room_id into rid from tl.workspace;
 v_bucket := to_timestamp(floor(extract(epoch from now()) / 900) * 900);
 ipkey := 'ip:' || encode(extensions.digest(coalesce(nullif(current_setting('request.headers', true), '')::jsonb->>'x-forwarded-for', 'unknown'), 'sha256'), 'hex');
 personkey := 'person:' || rid || ':' || left(coalesce(person, ''), 80);
 delete from tl.pin_attempts where tl.pin_attempts.bucket < now() - interval '1 day';
 insert into tl.pin_attempts values(ipkey, v_bucket, 1) on conflict(key) do update set attempts = case when tl.pin_attempts.bucket = excluded.bucket then tl.pin_attempts.attempts + 1 else 1 end, bucket = excluded.bucket returning attempts into n;
 if n > 60 then return jsonb_build_object('error', 'Demasiados intentos. Espera 15 minutos.'); end if;
 perform pg_advisory_xact_lock(hashtextextended(personkey, 0));
 if exists(select 1 from tl.pin_attempts where key = personkey and tl.pin_attempts.bucket = v_bucket and attempts >= 8) then
  return jsonb_build_object('error', 'Demasiados intentos. Espera 15 minutos.');
 end if;
 select * into credential from tl.employee_pins where room_id = rid and person_id = person and active;
 if pin is null or pin !~ '^[0-9]{6}$' or credential.pin_hash is null or extensions.crypt(pin, credential.pin_hash) is distinct from credential.pin_hash
  or not exists(select 1 from tl.rooms r cross join lateral jsonb_array_elements(r.data->'people') p where r.id = rid and p->>'id' = person and coalesce((p->>'active')::boolean, true)) then
  insert into tl.pin_attempts values(personkey, v_bucket, 1) on conflict(key) do update set attempts = case when tl.pin_attempts.bucket = excluded.bucket then tl.pin_attempts.attempts + 1 else 1 end, bucket = excluded.bucket;
  return jsonb_build_object('error', 'Nombre o PIN incorrecto.');
 end if;
 delete from tl.pin_attempts where key = personkey;
 delete from tl.worker_sessions where expires_at < now();
 session_token := encode(extensions.gen_random_bytes(32), 'hex');
 insert into tl.worker_sessions values(extensions.digest(session_token, 'sha256'), rid, person, now() + interval '12 hours');
 return jsonb_build_object('token', session_token, 'expires_at', now() + interval '12 hours');
end $$;

create or replace function tl.validate_section(sec_arg jsonb, prev_sec jsonb default null)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
 nm text := trim(coalesce(sec_arg->>'name', ''));
 slots jsonb; wslots jsonb := '[]'::jsonb; tmpls jsonb := '[]'::jsonb;
 min_v int; a_v numeric; b_v numeric; col text; rec jsonb;
begin
 if jsonb_typeof(sec_arg->'slots') = 'array' and jsonb_array_length(sec_arg->'slots') between 1 and 8 then
  slots := sec_arg->'slots';
 else
  slots := jsonb_build_array(jsonb_build_object('a', (sec_arg->>'a')::numeric, 'b', (sec_arg->>'b')::numeric, 'min', (sec_arg->>'min')::int));
 end if;

 if jsonb_typeof(sec_arg->'weekendSlots') = 'array' and jsonb_array_length(sec_arg->'weekendSlots') > 0 then
  if jsonb_array_length(sec_arg->'weekendSlots') > 8
   or exists(select 1 from jsonb_array_elements(sec_arg->'weekendSlots') sl where not coalesce((sl->>'min')::int between 1 and 50 and (sl->>'a')::numeric >= 0 and (sl->>'b')::numeric <= 24 and (sl->>'a')::numeric < (sl->>'b')::numeric, false)) then
   raise exception 'Tramos de fin de semana inválidos en %', nm;
  end if;
  wslots := sec_arg->'weekendSlots';
 end if;

 if jsonb_typeof(sec_arg->'templates') = 'array' and jsonb_array_length(sec_arg->'templates') > 0 then
  if jsonb_array_length(sec_arg->'templates') > 12
   or exists(select 1 from jsonb_array_elements(sec_arg->'templates') tp where not coalesce(length(trim(coalesce(tp->>'name', ''))) between 1 and 28 and (tp->>'a')::numeric >= 0 and (tp->>'b')::numeric <= 24 and (tp->>'a')::numeric < (tp->>'b')::numeric, false)) then
   raise exception 'Plantillas de turno inválidas en %', nm;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', trim(tp->>'name'), 'a', (tp->>'a')::numeric, 'b', (tp->>'b')::numeric)), '[]'::jsonb)
  into tmpls from jsonb_array_elements(sec_arg->'templates') tp;
 end if;

 if not coalesce(nm ~ '^[[:alnum:] ÁÉÍÓÚáéíóúÑñÜü_-]{1,32}$' and jsonb_array_length(sec_arg->'days') between 1 and 7, false)
  or exists(select 1 from jsonb_array_elements_text(sec_arg->'days') v where v::int not between 0 and 6)
  or exists(select 1 from jsonb_array_elements(slots) sl where not coalesce((sl->>'min')::int between 1 and 50 and (sl->>'a')::numeric >= 0 and (sl->>'b')::numeric <= 24 and (sl->>'a')::numeric < (sl->>'b')::numeric, false)) then
  raise exception 'Configuración de sección inválida en %', nm;
 end if;

 select min((sl->>'a')::numeric), max((sl->>'b')::numeric), max((sl->>'min')::int)
 into a_v, b_v, min_v
 from (
  select value sl from jsonb_array_elements(slots)
  union all
  select value sl from jsonb_array_elements(wslots)
 ) all_slots;

 col := case when coalesce(sec_arg->>'color', '') ~ '^#[0-9a-fA-F]{6}$' then lower(sec_arg->>'color') else coalesce(prev_sec->>'color', '') end;
 rec := jsonb_build_object(
  'name', coalesce(prev_sec->>'name', nm),
  'min', min_v,
  'a', a_v,
  'b', b_v,
  'days', sec_arg->'days',
  'slots', slots,
  'weekendSlots', wslots,
  'templates', tmpls,
  'relay', coalesce((sec_arg->>'relay')::boolean, false)
 );
 if col <> '' then rec := rec || jsonb_build_object('color', col); end if;
 return rec;
end $$;

create or replace function public.tl_manage(room uuid, token uuid, op text, args jsonb, week_start date default '2026-12-07')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 s jsonb; k jsonb; rec jsonb; idx int;
 pid text := args->>'id'; nm text := trim(coalesce(args->>'name', ''));
 sec jsonb; new_sec jsonb := '[]'::jsonb; item jsonb; existing jsonb;
 ordered_people jsonb := '[]'::jsonb; ord_id text; is_active boolean;
begin
 select data, keys into s, k from tl.rooms where id = room for update;
 if token is null or k is null or token::text is distinct from k->>'admin' then raise exception 'Se requiere acceso de encargado'; end if;
 sec := coalesce(s->'sections', '[{"name":"Cajeros","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Barreros","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Cocina","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Apoyo","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Heladores","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Anfitriones","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]}]'::jsonb);

 if op = 'section' then
  select n - 1 into idx from jsonb_array_elements(sec) with ordinality z(x, n) where lower(x->>'name') = lower(nm);
  if idx is null and jsonb_array_length(sec) >= 24 then raise exception 'Máximo 24 secciones'; end if;
  rec := tl.validate_section(args, case when idx is not null then sec->idx else null end);
  sec := case when idx is null then sec || jsonb_build_array(rec) else jsonb_set(sec, array[idx::text], rec) end;

 elsif op = 'batch_sections' then
  if jsonb_typeof(args->'sections') <> 'array' or jsonb_array_length(args->'sections') not between 1 and 24 then
   raise exception 'Lista de secciones inválida';
  end if;
  for item in select value from jsonb_array_elements(args->'sections') loop
   select x into existing from jsonb_array_elements(sec) x where lower(x->>'name') = lower(trim(coalesce(item->>'name', '')));
   rec := tl.validate_section(item, existing);
   if not exists(select 1 from jsonb_array_elements(new_sec) z where lower(z->>'name') = lower(rec->>'name')) then
    new_sec := new_sec || jsonb_build_array(rec);
   end if;
  end loop;
  -- Preservar secciones existentes que no venían en el lote
  for existing in select value from jsonb_array_elements(sec) loop
   if not exists(select 1 from jsonb_array_elements(new_sec) z where lower(z->>'name') = lower(existing->>'name')) then
    new_sec := new_sec || jsonb_build_array(existing);
   end if;
  end loop;
  if jsonb_array_length(new_sec) > 24 then raise exception 'Máximo 24 secciones'; end if;
  sec := new_sec;

 elsif op = 'employee' then
  is_active := coalesce((args->>'active')::boolean, true);
  if not coalesce(length(nm) between 1 and 50 and args->>'contract' in ('PT', '75', 'FT') and jsonb_array_length(args->'skills') between 1 and 24, false)
   or exists(select 1 from jsonb_array_elements_text(args->'skills') skill where not exists(select 1 from jsonb_array_elements(sec) x where x->>'name' = skill)) then
   raise exception 'Revisa nombre, contrato y secciones';
  end if;
  if coalesce(pid, '') = '' then
   if jsonb_array_length(s->'people') >= 80 then raise exception 'Máximo 80 empleados'; end if;
   pid := gen_random_uuid()::text; k := k || jsonb_build_object(pid, gen_random_uuid());
  else
   select n - 1 into idx from jsonb_array_elements(s->'people') with ordinality z(x, n) where x->>'id' = pid;
   if idx is null then raise exception 'Empleado inexistente'; end if;
  end if;
  rec := jsonb_strip_nulls(jsonb_build_object(
   'id', pid,
   'name', nm,
   'contract', args->>'contract',
   'skills', args->'skills',
   'active', case when is_active then null else false end
  ));
  if idx is null then
   s := jsonb_set(s, '{people}', s->'people' || jsonb_build_array(rec));
  else
   s := jsonb_set(s, array['people', idx::text], rec);
   if not is_active then
    delete from tl.worker_sessions where room_id = room and person_id = pid;
   end if;
  end if;

 elsif op = 'reorder_people' then
  if jsonb_typeof(args->'order') <> 'array' then raise exception 'Orden de nómina inválido'; end if;
  for ord_id in select value from jsonb_array_elements_text(args->'order') loop
   select x into existing from jsonb_array_elements(s->'people') x where x->>'id' = ord_id;
   if existing is not null and not exists(select 1 from jsonb_array_elements(ordered_people) o where o->>'id' = ord_id) then
    ordered_people := ordered_people || jsonb_build_array(existing);
   end if;
  end loop;
  for existing in select value from jsonb_array_elements(s->'people') loop
   if not exists(select 1 from jsonb_array_elements(ordered_people) o where o->>'id' = existing->>'id') then
    ordered_people := ordered_people || jsonb_build_array(existing);
   end if;
  end loop;
  s := jsonb_set(s, '{people}', ordered_people);
 else
  raise exception 'Operación inválida';
 end if;

 s := jsonb_set(s, '{sections}', sec);
 update tl.rooms set data = s, keys = k where id = room;
 return tl.view_state(tl.week_state(room, s, week_start), k, 'admin');
end $$;

create or replace function tl.normalize_shift_input(raw jsonb, default_sec text, keep_id text default null)
returns jsonb language sql immutable set search_path = '' as $$
 with parsed as (
  select
   coalesce(nullif(raw->>'kind', ''), case when coalesce((raw->>'pending')::boolean, false) then 'pendiente' else 'shift' end) k,
   left(trim(coalesce(raw->>'note', '')), 24) note_txt,
   coalesce((raw->>'locked')::boolean, false) is_locked,
   nullif(left(trim(coalesce(raw->>'exception', '')), 80), '') exc_txt
 )
 select jsonb_strip_nulls(jsonb_build_object(
  'id', coalesce(nullif(keep_id, ''), gen_random_uuid()::text),
  'sec', coalesce(nullif(raw->>'section', ''), nullif(raw->>'sec', ''), default_sec),
  'p', raw->>'p',
  'd', (raw->>'d')::int,
  'a', case when (k in ('pendiente', 'vacaciones', 'cumpleanos', 'paseo', 'permiso', 'oficina', 'tejedora') or (k = 'otro_local' and coalesce((raw->>'a')::numeric, 0) >= coalesce((raw->>'b')::numeric, 0))) then 0 else (raw->>'a')::numeric end,
  'b', case when (k in ('pendiente', 'vacaciones', 'cumpleanos', 'paseo', 'permiso', 'oficina', 'tejedora') or (k = 'otro_local' and coalesce((raw->>'a')::numeric, 0) >= coalesce((raw->>'b')::numeric, 0))) then 0 else (raw->>'b')::numeric end,
  'kind', case when k = 'shift' then null else k end,
  'pending', case when k = 'pendiente' then true else null end,
  'creditH', case when k in ('vacaciones', 'cumpleanos', 'paseo', 'permiso', 'oficina', 'tejedora', 'otro_local') and raw ? 'creditH' and coalesce((raw->>'a')::numeric, 0) >= coalesce((raw->>'b')::numeric, 0) then (raw->>'creditH')::numeric else null end,
  'note', nullif(note_txt, ''),
  'locked', case when is_locked then true else null end,
  'exception', exc_txt
 ))
 from parsed
$$;

create or replace function public.tl_action(room uuid, token uuid, op text default 'read', args jsonb default '{}', week_start date default '2026-12-07')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 base_s jsonb; s jsonb; k jsonb; actor text; t jsonb; req jsonb;
 ix int; sx int; target text := args->>'person';
 c jsonb; rr jsonb; src_s jsonb; class_owner text;
 buf numeric; extra_h int; extra_d boolean; extra_len boolean;
 person_rec jsonb; default_sec text; d_item int; sh_item jsonb; kept_shifts jsonb; kept_reqs jsonb;
 sec_filter text; ev_kind text; ev_note text; ev_mode text; cr numeric;
 new_p jsonb; new_id text; imp_shifts jsonb := '[]'::jsonb; imp_mode text; clean_events boolean;
begin
 if op = 'read' then select data, keys into base_s, k from tl.rooms where id = room;
 else select data, keys into base_s, k from tl.rooms where id = room for update; end if;
 select key into actor from jsonb_each_text(k) where value = token::text;
 if actor is null then raise exception 'Enlace inválido o caducado'; end if;

 s := tl.week_state(room, base_s, week_start);
 select x, n - 1 into t, sx from jsonb_array_elements(s->'shifts') with ordinality z(x, n) where x->>'id' = args->>'shift';
 select x, n - 1 into req, ix from jsonb_array_elements(s->'requests') with ordinality z(x, n) where x->>'id' = args->>'shift';

 if op = 'leave' and actor = t->>'p' and req is null then
  s := jsonb_set(s, '{requests}', s->'requests' || jsonb_build_array(jsonb_build_object('id', t->>'id', 'owner', actor, 'state', 'open', 'to', '', 'declined', '[]'::jsonb)));
  perform tl.save_week(room, week_start, s);

 elsif op = 'offer' and actor = 'admin' and req->>'state' in ('open', 'offered') and target <> t->>'p' and not ((req->'declined') ? target) and tl.fits(s, target, t) then
  s := jsonb_set(s, array['requests', ix::text], req || jsonb_build_object('state', 'offered', 'to', target));
  perform tl.save_week(room, week_start, s);

 elsif op = 'deny' and actor = 'admin' and req->>'state' in ('open', 'offered') then
  s := jsonb_set(s, array['requests', ix::text], req || jsonb_build_object('state', 'denied', 'to', ''));
  perform tl.save_week(room, week_start, s);

 elsif op in ('accept', 'decline') and req->>'to' = actor and req->>'state' = 'offered' then
  if op = 'accept' then
   if not tl.fits(s, actor, t) then raise exception 'Tu disponibilidad cambió. Rechaza la oferta para pedir otra cobertura.'; end if;
   s := jsonb_set(s, array['shifts', sx::text, 'p'], to_jsonb(actor));
   req := req || jsonb_build_object('state', 'accepted');
  else
   req := req || jsonb_build_object('state', 'open', 'to', '', 'declined', req->'declined' || to_jsonb(actor));
  end if;
  s := jsonb_set(s, array['requests', ix::text], req);
  perform tl.save_week(room, week_start, s);

 elsif op = 'classes' and jsonb_typeof(args->'blocks') = 'array' and jsonb_array_length(args->'blocks') <= 150 then
  class_owner := case when actor = 'admin' then coalesce(nullif(target, ''), '') else actor end;
  if class_owner = '' then raise exception 'Selecciona un empleado'; end if;
  for c in select value from jsonb_array_elements(args->'blocks') loop
   if not (c ?& array['d', 'a', 'b']) or not coalesce((c->>'d')::int between 0 and 6 and (c->>'a')::numeric >= 0 and (c->>'b')::numeric <= 24 and (c->>'a')::numeric < (c->>'b')::numeric, false) then
    raise exception 'Horario de ocupación inválido';
   end if;
  end loop;
  select coalesce(jsonb_agg(z), '[]'::jsonb) into c
  from (
   select x z from jsonb_array_elements(base_s->'classes') x where x->>'p' <> class_owner
   union all
   select jsonb_strip_nulls(jsonb_build_object(
    'p', class_owner,
    'd', (x->>'d')::int,
    'a', (x->>'a')::numeric,
    'b', (x->>'b')::numeric,
    'kind', case when x->>'kind' in ('class', 'job', 'personal', 'unavailable') then x->>'kind' else 'class' end,
    'label', nullif(left(trim(coalesce(x->>'label', '')), 40), '')
   ))
   from jsonb_array_elements(args->'blocks') x
  ) allrows;
  base_s := jsonb_set(base_s, '{classes}', c);
  update tl.rooms set data = base_s where id = room;
  s := tl.week_state(room, base_s, week_start);

 elsif op = 'rule' and actor = 'admin' and args->>'contract' in ('PT', '75', 'FT') then
  rr := args->'rule';
  if not coalesce((rr->>'minH')::int between 0 and (rr->>'maxH')::int and (rr->>'maxH')::int between 1 and 80 and (rr->>'minD')::int between 1 and (rr->>'maxD')::int and (rr->>'maxD')::int <= 7 and jsonb_array_length(rr->'lengths') between 1 and 20, false)
   or exists(select 1 from jsonb_array_elements_text(rr->'lengths') v where v::numeric not between 1 and 14 or mod((v::numeric * 2), 1) <> 0) then
   raise exception 'Revisa los límites del contrato (duraciones válidas de 1 a 14 h en tramos de 0.5 h).';
  end if;
  base_s := jsonb_set(base_s, array['rules', args->>'contract'], rr);
  update tl.rooms set data = base_s where id = room;
  s := tl.week_state(room, base_s, week_start);

 elsif op = 'settings' and actor = 'admin' then
  buf := coalesce((args->>'classBuffer')::numeric, coalesce((base_s->>'classBuffer')::numeric, 0));
  if buf not in (0, 0.5, 1) then raise exception 'Margen de ocupación inválido'; end if;
  extra_h := coalesce((args->>'exceptionMaxExtraH')::int, coalesce((base_s->>'exceptionMaxExtraH')::int, 4));
  if extra_h not between 0 and 16 then raise exception 'Tope de horas extra inválido'; end if;
  extra_d := coalesce((args->>'exceptionAllowExtraDay')::boolean, coalesce((base_s->>'exceptionAllowExtraDay')::boolean, false));
  extra_len := coalesce((args->>'exceptionAllowLength')::boolean, coalesce((base_s->>'exceptionAllowLength')::boolean, true));
  base_s := base_s || jsonb_build_object(
   'classBuffer', buf,
   'exceptionMaxExtraH', extra_h,
   'exceptionAllowExtraDay', extra_d,
   'exceptionAllowLength', extra_len
  );
  update tl.rooms set data = base_s where id = room;
  s := tl.week_state(room, base_s, week_start);

 elsif op = 'assign' and actor = 'admin' then
  select p into person_rec from jsonb_array_elements(s->'people') p where p->>'id' = target;
  if person_rec is null then raise exception 'Empleado no encontrado'; end if;
  default_sec := coalesce(person_rec->'skills'->>0, s->'sections'->0->>'name', '');
  t := tl.normalize_shift_input(args || jsonb_build_object('p', target), default_sec);
  if not coalesce((t->>'d')::int between 0 and 6 and tl.can_assign_manual(s, target, t), false) or jsonb_array_length(s->'shifts') >= 300 then
   raise exception 'El turno choca con otro turno o permiso del mismo día.';
  end if;
  s := jsonb_set(s, '{shifts}', s->'shifts' || jsonb_build_array(t));
  perform tl.save_week(room, week_start, s);

 elsif op = 'edit_shift' and actor = 'admin' and t is not null then
  select p into person_rec from jsonb_array_elements(s->'people') p where p->>'id' = t->>'p';
  default_sec := coalesce(t->>'sec', person_rec->'skills'->>0, '');
  t := tl.normalize_shift_input(
   jsonb_build_object(
    'p', t->>'p',
    'd', coalesce((args->>'d')::int, (t->>'d')::int),
    'section', coalesce(args->>'section', t->>'sec'),
    'a', case when args ? 'a' then args->'a' else t->'a' end,
    'b', case when args ? 'b' then args->'b' else t->'b' end,
    'kind', coalesce(args->>'kind', case when coalesce((args->>'pending')::boolean, false) then 'pendiente' else 'shift' end),
    'pending', args->'pending',
    'creditH', case when args ? 'creditH' then args->'creditH' else null end,
    'note', case when args ? 'note' then args->'note' else t->'note' end,
    'locked', case when args ? 'locked' then args->'locked' else coalesce(t->'locked', 'false'::jsonb) end
   ),
   default_sec,
   t->>'id'
  );
  if not coalesce((t->>'d')::int between 0 and 6 and tl.can_assign_manual(s, t->>'p', t), false) then
   raise exception 'El turno editado choca con otro turno o permiso del mismo día.';
  end if;
  s := jsonb_set(s, array['shifts', sx::text], t);
  perform tl.save_week(room, week_start, s);

 elsif op = 'set_person_days' and actor = 'admin' then
  select p into person_rec from jsonb_array_elements(s->'people') p where p->>'id' = target;
  if person_rec is null then raise exception 'Empleado no encontrado'; end if;
  if jsonb_typeof(args->'days') <> 'array' or jsonb_array_length(args->'days') not between 1 and 7
   or jsonb_typeof(args->'items') <> 'array' or jsonb_array_length(args->'items') > 4 then
   raise exception 'Selección de días o turnos inválida';
  end if;
  default_sec := coalesce(person_rec->'skills'->>0, s->'sections'->0->>'name', '');

  -- Quitar turnos previos de esta persona en los días indicados
  select coalesce(jsonb_agg(x), '[]'::jsonb) into kept_shifts
  from jsonb_array_elements(s->'shifts') x
  where not (x->>'p' = target and (args->'days') @> jsonb_build_array((x->>'d')::int));
  s := jsonb_set(s, '{shifts}', kept_shifts);

  for d_item in select value::int from jsonb_array_elements_text(args->'days') loop
   if d_item not between 0 and 6 then raise exception 'Día inválido'; end if;
   for sh_item in select value from jsonb_array_elements(args->'items') loop
    t := tl.normalize_shift_input(sh_item || jsonb_build_object('p', target, 'd', d_item), default_sec);
    if not tl.can_assign_manual(s, target, t) then
     raise exception 'Uno de los turnos choca con otro del mismo día o un permiso aprobado.';
    end if;
    s := jsonb_set(s, '{shifts}', s->'shifts' || jsonb_build_array(t));
    if jsonb_array_length(s->'shifts') > 300 then raise exception 'Máximo 300 turnos por semana'; end if;
   end loop;
  end loop;

  select coalesce(jsonb_agg(q), '[]'::jsonb) into kept_reqs
  from jsonb_array_elements(s->'requests') q
  where exists(select 1 from jsonb_array_elements(s->'shifts') c where c->>'id' = q->>'id');
  s := jsonb_set(s, '{requests}', kept_reqs);
  perform tl.save_week(room, week_start, s);

 elsif op = 'day_event' and actor = 'admin' then
  d_item := (args->>'d')::int;
  if d_item is null or d_item not between 0 and 6 then raise exception 'Día inválido'; end if;
  ev_mode := coalesce(args->>'mode', 'set');
  ev_kind := coalesce(nullif(args->>'kind', ''), 'paseo');
  ev_note := left(trim(coalesce(args->>'note', '')), 24);
  sec_filter := coalesce(nullif(args->>'section', ''), '');

  select coalesce(jsonb_agg(x), '[]'::jsonb) into kept_shifts
  from jsonb_array_elements(s->'shifts') x
  where (x->>'d')::int <> d_item
   or (sec_filter <> '' and x->>'sec' <> sec_filter and not exists(select 1 from jsonb_array_elements(s->'people') p where p->>'id' = x->>'p' and p->'skills'->>0 = sec_filter))
   or coalesce((x->>'locked')::boolean, false);
  s := jsonb_set(s, '{shifts}', kept_shifts);

  if ev_mode = 'set' then
   for person_rec in select value from jsonb_array_elements(s->'people')
    where coalesce((value->>'active')::boolean, true)
      and (sec_filter = '' or value->'skills'->>0 = sec_filter)
   loop
    if not exists(select 1 from jsonb_array_elements(s->'shifts') x where x->>'p' = person_rec->>'id' and (x->>'d')::int = d_item) then
     cr := coalesce((args->>'creditH')::numeric, case person_rec->>'contract' when 'FT' then 8 when '75' then 6 else 4 end);
     t := tl.normalize_shift_input(
      jsonb_build_object('p', person_rec->>'id', 'd', d_item, 'a', 0, 'b', 0, 'kind', ev_kind, 'creditH', cr, 'note', ev_note),
      coalesce(person_rec->'skills'->>0, '')
     );
     s := jsonb_set(s, '{shifts}', s->'shifts' || jsonb_build_array(t));
     if jsonb_array_length(s->'shifts') > 300 then raise exception 'Máximo 300 turnos por semana'; end if;
    end if;
   end loop;
  end if;

  select coalesce(jsonb_agg(q), '[]'::jsonb) into kept_reqs
  from jsonb_array_elements(s->'requests') q
  where exists(select 1 from jsonb_array_elements(s->'shifts') c where c->>'id' = q->>'id');
  s := jsonb_set(s, '{requests}', kept_reqs);
  perform tl.save_week(room, week_start, s);

 elsif op = 'import_week' and actor = 'admin' then
  imp_mode := coalesce(args->>'mode', 'replace');
  if jsonb_typeof(args->'shifts') <> 'array' or jsonb_array_length(args->'shifts') > 300 then
   raise exception 'Máximo 300 turnos al importar una semana.';
  end if;

  -- Crear empleados nuevos si vienen en newPeople
  if jsonb_typeof(args->'newPeople') = 'array' and jsonb_array_length(args->'newPeople') > 0 then
   for new_p in select value from jsonb_array_elements(args->'newPeople') loop
    if jsonb_array_length(base_s->'people') >= 80 then raise exception 'Máximo 80 empleados'; end if;
    new_id := coalesce(nullif(new_p->>'id', ''), gen_random_uuid()::text);
    k := k || jsonb_build_object(new_id, gen_random_uuid());
    base_s := jsonb_set(
     base_s,
     '{people}',
     base_s->'people' || jsonb_build_array(jsonb_build_object(
      'id', new_id,
      'name', left(trim(new_p->>'name'), 50),
      'contract', case when new_p->>'contract' in ('FT', '75', 'PT') then new_p->>'contract' else 'PT' end,
      'skills', new_p->'skills'
     ))
    );
   end loop;
   update tl.rooms set data = base_s, keys = k where id = room;
   s := tl.week_state(room, base_s, week_start);
  end if;

  if imp_mode = 'replace' then
   s := jsonb_set(s, '{shifts}', '[]'::jsonb);
  end if;

  for sh_item in select value from jsonb_array_elements(args->'shifts') loop
   select p into person_rec from jsonb_array_elements(s->'people') p where p->>'id' = sh_item->>'p';
   if person_rec is null then raise exception 'Empleado importado no encontrado: %', sh_item->>'p'; end if;
   t := tl.normalize_shift_input(sh_item, coalesce(person_rec->'skills'->>0, ''));
   if not coalesce((t->>'d')::int between 0 and 6 and tl.can_assign_manual(s, t->>'p', t), false) then
    raise exception 'Turno importado incompatible en % (día %)', person_rec->>'name', (t->>'d')::int + 1;
   end if;
   s := jsonb_set(s, '{shifts}', s->'shifts' || jsonb_build_array(t));
   if jsonb_array_length(s->'shifts') > 300 then raise exception 'Máximo 300 turnos por semana'; end if;
  end loop;

  s := jsonb_set(s, '{requests}', '[]'::jsonb);
  perform tl.save_week(room, week_start, s);

 elsif op = 'remove_shift' and actor = 'admin' and t is not null then
  select coalesce(jsonb_agg(x), '[]'::jsonb) into c from jsonb_array_elements(s->'shifts') x where x->>'id' <> t->>'id';
  s := jsonb_set(s, '{shifts}', c);
  select coalesce(jsonb_agg(x), '[]'::jsonb) into rr from jsonb_array_elements(s->'requests') x where x->>'id' <> t->>'id';
  s := jsonb_set(s, '{requests}', rr);
  perform tl.save_week(room, week_start, s);

 elsif op = 'copy_week' and actor = 'admin' then
  src_s := tl.week_state(room, base_s, (args->>'from_week')::date);
  clean_events := coalesce((args->>'clean_events')::boolean, true);
  select coalesce(jsonb_agg((x - 'locked' - 'exception') || jsonb_build_object('id', gen_random_uuid())), '[]'::jsonb)
  into c
  from jsonb_array_elements(src_s->'shifts') x
  where (
   not clean_events
   or (tl.shift_kind(x) = 'shift' and not tl.is_day_status(x))
  )
  and exists(
   select 1 from jsonb_array_elements(base_s->'people') p
   where p->>'id' = x->>'p' and coalesce((p->>'active')::boolean, true)
  );
  s := s || jsonb_build_object('shifts', c, 'requests', '[]'::jsonb);
  perform tl.save_week(room, week_start, s);

 elsif op = 'publish_week' and actor = 'admin' then
  perform tl.publish_week(room, base_s, week_start);
  s := tl.week_state(room, base_s, week_start);

 elsif op <> 'read' or op is null then
  raise exception 'Acción no disponible para este rol o estado';
 end if;

 return tl.view_state(s, k, actor);
end $$;

create or replace function public.tl_apply_plan(room uuid, token uuid, expected jsonb, plan jsonb, week_start date default '2026-12-07')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare base_s jsonb; s jsonb; k jsonb; t jsonb;
begin
 select data, keys into base_s, k from tl.rooms where id = room for update;
 if k is null or token is null or token::text is distinct from k->>'admin' then raise exception 'Se requiere acceso de encargado'; end if;
 s := tl.week_state(room, base_s, week_start);
 if (s->'shifts') is distinct from (expected->'shifts') then raise exception 'La semana ha cambiado. Actualiza y genera otra propuesta.'; end if;
 if jsonb_typeof(plan) is distinct from 'array' or jsonb_array_length(plan) not between 1 and 300 or jsonb_array_length(s->'shifts') + jsonb_array_length(plan) > 300 then
  raise exception 'Propuesta inválida';
 end if;
 for t in select value from jsonb_array_elements(plan) loop
  t := tl.normalize_shift_input(t, '');
  if not coalesce((t->>'d')::int between 0 and 6 and tl.can_assign_manual(s, t->>'p', t) and tl.no_fixed_conflict(s, t->>'p', t), false) then
   raise exception 'Hay un turno incompatible con disponibilidad, permisos u ocupaciones fijas. Actualiza la propuesta.';
  end if;
  s := jsonb_set(s, '{shifts}', s->'shifts' || jsonb_build_array(t));
 end loop;
 perform tl.save_week(room, week_start, s);
 return tl.view_state(s, k, 'admin');
end $$;

create or replace function public.tl_replace_week_plan(
 room uuid,
 token uuid,
 expected_shifts jsonb,
 next_shifts jsonb,
 week_start date default '2026-12-07'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 base_s jsonb; s jsonb; k jsonb; temp_s jsonb; t jsonb; prev jsonb; clean_id text;
 clean_shifts jsonb := '[]'::jsonb; kept_reqs jsonb;
begin
 select data, keys into base_s, k from tl.rooms where id = room for update;
 if k is null or token is null or token::text is distinct from k->>'admin' then raise exception 'Se requiere acceso de encargado'; end if;
 s := tl.week_state(room, base_s, week_start);
 if (s->'shifts') is distinct from coalesce(expected_shifts, '[]'::jsonb) then
  raise exception 'La semana cambió mientras revisabas el reacomodo. Vuelve a generar la propuesta.';
 end if;
 if jsonb_typeof(next_shifts) is distinct from 'array' or jsonb_array_length(next_shifts) > 300 then
  raise exception 'Propuesta de reacomodo inválida (máximo 300 turnos).';
 end if;

 -- Conservar intactos todos los turnos bloqueados con candado o estados especiales (PENDIENTE, VACACIONES, etc.)
 if exists(
  select 1 from jsonb_array_elements(s->'shifts') old_t
  where (coalesce((old_t->>'locked')::boolean, false) or tl.is_day_status(old_t))
    and not exists(
     select 1 from jsonb_array_elements(next_shifts) new_t
     where new_t->>'id' = old_t->>'id'
       and new_t->>'p' = old_t->>'p'
       and (new_t->>'d')::int = (old_t->>'d')::int
       and (new_t->>'a')::numeric = (old_t->>'a')::numeric
       and (new_t->>'b')::numeric = (old_t->>'b')::numeric
       and new_t->>'sec' = old_t->>'sec'
    )
 ) then
  raise exception 'No se pueden mover turnos con candado ni estados especiales en automático.';
 end if;

 temp_s := jsonb_set(s, '{shifts}', '[]'::jsonb);
 for t in select value from jsonb_array_elements(next_shifts) loop
  prev := null;
  if coalesce(t->>'id', '') <> '' then
   select x into prev from jsonb_array_elements(s->'shifts') x where x->>'id' = t->>'id';
  end if;
  clean_id := case
   when prev is not null and not exists(select 1 from jsonb_array_elements(clean_shifts) c where c->>'id' = prev->>'id') then prev->>'id'
   else gen_random_uuid()::text
  end;
  t := tl.normalize_shift_input(t, '', clean_id);

  if not coalesce((t->>'d')::int between 0 and 6 and tl.can_assign_manual(temp_s, t->>'p', t), false) then
   raise exception 'El reacomodo contiene un cruce de turnos o permisos.';
  end if;

  if (prev is null or prev->>'p' <> t->>'p' or (prev->>'d')::int <> (t->>'d')::int or (prev->>'a')::numeric <> (t->>'a')::numeric or (prev->>'b')::numeric <> (t->>'b')::numeric)
   and not tl.no_fixed_conflict(temp_s, t->>'p', t) then
   raise exception 'El reacomodo no puede solapar ocupaciones fijas ni coberturas confirmadas.';
  end if;

  clean_shifts := clean_shifts || jsonb_build_array(t);
  temp_s := jsonb_set(temp_s, '{shifts}', clean_shifts);
 end loop;

 select coalesce(jsonb_agg(q), '[]'::jsonb) into kept_reqs
 from jsonb_array_elements(s->'requests') q
 where exists(select 1 from jsonb_array_elements(clean_shifts) c where c->>'id' = q->>'id');

 s := s || jsonb_build_object('shifts', clean_shifts, 'requests', kept_reqs);
 perform tl.save_week(room, week_start, s);
 return tl.view_state(s, k, 'admin');
end $$;

create or replace function public.tl_access(op text default 'read', args jsonb default '{}', week_start date default '2026-12-07')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 account public.tl_accounts;
 rid uuid; secret uuid; result jsonb;
 pin_code text; pin_enabled boolean;
 la numeric; lb numeric; start_d date; end_d date; lid text;
begin
 select * into account from public.tl_accounts where id = auth.uid() and active;
 if account.id is null then raise exception 'Cuenta sin acceso o desactivada'; end if;
 if op = 'account' then return jsonb_build_object('id', account.id, 'username', account.username, 'role', account.role); end if;

 select w.room_id, (r.keys->>'admin')::uuid into rid, secret from tl.workspace w join tl.rooms r on r.id = w.room_id;

 if op = 'pin_info' then
  if not exists(select 1 from tl.rooms r cross join lateral jsonb_array_elements(r.data->'people') p where r.id = rid and p->>'id' = args->>'person') then raise exception 'Empleado no encontrado'; end if;
  perform tl.seed_employee_pins(rid);
  return (select jsonb_build_object('pin', extensions.pgp_sym_decrypt(pin_cipher, (select key from tl.pin_secret)), 'active', active) from tl.employee_pins where room_id = rid and person_id = args->>'person');
 elsif op = 'pin_set' then
  pin_code := args->>'pin'; pin_enabled := coalesce((args->>'active')::boolean, true);
  if pin_code is null or pin_code !~ '^[0-9]{6}$' then raise exception 'El PIN debe tener seis dígitos'; end if;
  if not exists(select 1 from tl.rooms r cross join lateral jsonb_array_elements(r.data->'people') p where r.id = rid and p->>'id' = args->>'person') then raise exception 'Empleado no encontrado'; end if;
  update tl.employee_pins set pin_hash = extensions.crypt(pin_code, extensions.gen_salt('bf', 8)), pin_cipher = extensions.pgp_sym_encrypt(pin_code, (select key from tl.pin_secret)), active = pin_enabled where room_id = rid and person_id = args->>'person';
  delete from tl.worker_sessions where room_id = rid and person_id = args->>'person';
  return jsonb_build_object('ok', true);
 elsif op = 'leave_decide' then
  if jsonb_typeof(args->'ids') = 'array' and jsonb_array_length(args->'ids') between 1 and 31 then
   for lid in select value from jsonb_array_elements_text(args->'ids') loop
    perform tl.decide_leave(lid::uuid, args->>'decision', coalesce((args->>'clear_shifts')::boolean, false));
   end loop;
  else
   perform tl.decide_leave((args->>'id')::uuid, args->>'decision', coalesce((args->>'clear_shifts')::boolean, false));
  end if;
  result := public.tl_action(rid, secret, 'read', '{}', week_start);
 elsif op = 'admin_leave' then
  start_d := (args->>'day')::date;
  end_d := coalesce(nullif(args->>'end_day', '')::date, start_d);
  la := case when nullif(args->>'a', '') is not null then (args->>'a')::numeric else null end;
  lb := case when nullif(args->>'b', '') is not null then (args->>'b')::numeric else null end;
  perform tl.admin_set_leave(rid, args->>'person', start_d, end_d, la, lb, coalesce(args->>'reason', ''), coalesce((args->>'clear_shifts')::boolean, true));
  result := public.tl_action(rid, secret, 'read', '{}', week_start);
 elsif op = 'admin_leave_delete' then
  perform tl.admin_delete_leave(rid, (args->>'id')::uuid);
  result := public.tl_action(rid, secret, 'read', '{}', week_start);
 elsif op = 'adopt_room' and account.role = 'admin' then
  if not exists(select 1 from tl.rooms where id = (args->>'room')::uuid and keys->>'admin' = args->>'token') then raise exception 'No se pudo recuperar la sala anterior'; end if;
  update tl.workspace set room_id = (args->>'room')::uuid;
  return jsonb_build_object('ok', true);
 elsif op = 'plan' then
  result := public.tl_apply_plan(rid, secret, args->'expected', args->'plan', week_start);
 elsif op = 'replan' then
  result := public.tl_replace_week_plan(rid, secret, args->'expected_shifts', args->'shifts', week_start);
 elsif op in ('employee', 'section', 'reorder_people', 'batch_sections') then
  result := public.tl_manage(rid, secret, op, args, week_start);
 elsif op = 'image' then
  return to_jsonb(public.tl_class_image(rid, secret, args->>'op', args->>'payload', args->>'person'));
 elsif op in ('read', 'leave', 'offer', 'deny', 'accept', 'decline', 'classes', 'rule', 'settings', 'assign', 'edit_shift', 'set_person_days', 'day_event', 'import_week', 'remove_shift', 'copy_week', 'publish_week') then
  result := public.tl_action(rid, secret, op, args, week_start);
 else
  raise exception 'Acción no disponible';
 end if;

 if op = 'deny' then
  perform tl.reject_linked_leave(rid, week_start, args->>'shift');
  result := public.tl_action(rid, secret, 'read', '{}', week_start);
 end if;

 return (result - 'links' - 'room' - 'key') || jsonb_build_object('leave_requests', tl.leave_list(rid));
end $$;

revoke all on function public.tl_manage(uuid, uuid, text, jsonb, date) from public, anon, authenticated;
revoke all on function public.tl_action(uuid, uuid, text, jsonb, date) from public, anon, authenticated;
revoke all on function public.tl_apply_plan(uuid, uuid, jsonb, jsonb, date) from public, anon, authenticated;
revoke all on function public.tl_replace_week_plan(uuid, uuid, jsonb, jsonb, date) from public, anon, authenticated;
revoke all on function public.tl_access(text, jsonb, date) from public, anon;
grant execute on function public.tl_access(text, jsonb, date) to authenticated;
revoke all on function public.tl_worker_directory() from public;
grant execute on function public.tl_worker_directory() to anon, authenticated;
revoke all on function public.tl_worker_login(text, text) from public;
grant execute on function public.tl_worker_login(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
