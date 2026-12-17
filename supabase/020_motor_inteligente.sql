-- Fases 4–7: Motor inteligente de horarios
-- 1. Instantánea de publicación en tl.weeks (published_shifts, published_at) para diff de correcciones.
-- 2. Permisos multi-día (empleado y administrador) + eliminación/cancelación desde encargado.
-- 3. Ocupaciones fijas generalizadas (kind, label en classes).
-- 4. Secciones con demanda diferenciada Lun–Jue vs. Vie–Dom (weekendSlots) y plantillas de turno (templates).
-- 5. Estados especiales de turno (pending = PENDIENTE, note = BODEGA/tarea, locked = candado, exception = etiqueta).
-- 6. Configuración de excepciones Nivel 3 y RPC atómica tl_replace_week_plan (tope ampliado a 300 turnos).

alter table tl.weeks
 add column if not exists published_shifts jsonb,
 add column if not exists published_at timestamptz;

create or replace function tl.week_state(rid uuid, s jsonb, w date)
returns jsonb language sql stable set search_path = '' as $$
 select coalesce(
  (select s || jsonb_build_object(
    'shifts', wk.shifts,
    'requests', wk.requests,
    'published_shifts', wk.published_shifts,
    'published_at', wk.published_at
   )
   from tl.weeks wk where wk.room_id = rid and wk.week_start = w),
  case
   when w = date '2026-12-07' then s || jsonb_build_object('published_shifts', null, 'published_at', null)
   else s || jsonb_build_object('shifts', '[]'::jsonb, 'requests', '[]'::jsonb, 'published_shifts', null, 'published_at', null)
  end
 ) || jsonb_build_object(
  'time_off',
  coalesce(
   (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('p', person_id, 'd', day - w, 'a', a, 'b', b, 'reason', nullif(reason, ''))))
    from tl.time_off
    where room_id = rid and day >= w and day < w + 7 and state in ('covering', 'approved')),
   '[]'::jsonb
  )
 )
$$;

create or replace function tl.publish_week(rid uuid, s jsonb, w date)
returns void language plpgsql set search_path = '' as $$
declare cur jsonb;
begin
 cur := tl.week_state(rid, s, w);
 insert into tl.weeks(room_id, week_start, shifts, requests, published_shifts, published_at, updated_at)
 values (rid, w, coalesce(cur->'shifts', '[]'::jsonb), coalesce(cur->'requests', '[]'::jsonb), coalesce(cur->'shifts', '[]'::jsonb), now(), now())
 on conflict (room_id, week_start)
 do update set
  shifts = excluded.shifts,
  requests = excluded.requests,
  published_shifts = excluded.published_shifts,
  published_at = excluded.published_at,
  updated_at = now();
end $$;

create or replace function tl.can_assign_manual(s jsonb, pid text, t jsonb)
returns boolean language sql stable set search_path = '' as $$
 with person as (select p from jsonb_array_elements(s->'people') p where p->>'id' = pid),
 assigned as (select x from jsonb_array_elements(s->'shifts') x where x->>'p' = pid and x->>'id' <> coalesce(t->>'id', '')),
 is_pend as (select coalesce((t->>'pending')::boolean, false) pend)
 select coalesce((
  select (p->'skills') ? (t->>'sec')
   and (
    (is_pend.pend and (t->>'a')::numeric = 0 and (t->>'b')::numeric = 0)
    or (not is_pend.pend and (t->>'a')::numeric >= 0 and (t->>'b')::numeric <= 24 and (t->>'a')::numeric < (t->>'b')::numeric)
   )
   and not exists(
    select 1 from jsonb_array_elements(coalesce(s->'time_off', '[]'::jsonb)) leave_day
    where leave_day->>'p' = pid and (leave_day->>'d')::int = (t->>'d')::int
      and (
       not (leave_day ? 'a')
       or (not is_pend.pend and (leave_day->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (leave_day->>'b')::numeric)
      )
   )
   and not exists(
    select 1 from assigned
    where (x->>'d')::int = (t->>'d')::int
      and (
       is_pend.pend
       or coalesce((x->>'pending')::boolean, false)
       or ((x->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (x->>'b')::numeric)
      )
   )
  from person, is_pend
 ), false)
$$;

create or replace function tl.no_fixed_conflict(s jsonb, pid text, t jsonb)
returns boolean language sql stable set search_path = '' as $$
 with is_pend as (select coalesce((t->>'pending')::boolean, false) pend)
 select not exists(
  select 1 from jsonb_array_elements(coalesce(s->'classes', '[]'::jsonb)) c, is_pend
  where c->>'p' = pid and (c->>'d')::int = (t->>'d')::int
    and (
     (is_pend.pend and (c->>'a')::numeric <= 0 and (c->>'b')::numeric >= 24)
     or (not is_pend.pend and (c->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (c->>'b')::numeric)
    )
 )
 and not exists(
  select 1
  from jsonb_array_elements(coalesce(s->'requests', '[]'::jsonb)) req
  join lateral jsonb_array_elements(coalesce(s->'shifts', '[]'::jsonb)) y on y->>'id' = req->>'id'
  cross join is_pend
  where req->>'owner' = pid and req->>'state' = 'accepted' and (y->>'d')::int = (t->>'d')::int
    and (
     is_pend.pend
     or coalesce((y->>'pending')::boolean, false)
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
 totals as (select coalesce(sum((x->>'b')::numeric - (x->>'a')::numeric), 0) h, count(distinct (x->>'d')::int) d from week)
 select coalesce((
  select not coalesce((t->>'pending')::boolean, false)
   and tl.can_assign_manual(s, pid, t)
   and tl.no_fixed_conflict(s, pid, t)
   and totals.h <= (r->>'maxH')::int
   and totals.d <= (r->>'maxD')::int
   and (r->'lengths') @> jsonb_build_array((t->>'b')::numeric - (t->>'a')::numeric)
  from rules, totals
 ), false)
$$;

drop function if exists tl.decide_leave(uuid, text);
create or replace function tl.decide_leave(request_id uuid, decision text, clear_shifts boolean default false)
returns void language plpgsql set search_path = '' as $$
declare r tl.time_off; s jsonb; w date; t jsonb; ids jsonb := '[]'::jsonb; requests jsonb; kept_shifts jsonb;
begin
 select r1.* into r from tl.time_off r1 join tl.workspace ws on ws.room_id = r1.room_id where r1.id = request_id;
 if r.id is null then raise exception 'Solicitud no encontrada'; end if;
 select data into s from tl.rooms where id = r.room_id for update;
 select * into r from tl.time_off where id = request_id for update;
 if r.state <> 'pending' then raise exception 'La solicitud ya fue atendida. Actualiza Coberturas.'; end if;
 if decision = 'deny' then update tl.time_off set state = 'denied' where id = r.id; return; end if;
 if decision <> 'approve' then raise exception 'Decisión inválida'; end if;

 w := date_trunc('week', r.day)::date;
 s := tl.week_state(r.room_id, s, w);
 requests := s->'requests';

 for t in
  select value from jsonb_array_elements(s->'shifts')
  where value->>'p' = r.person_id and (value->>'d')::int = r.day - w
    and (
     r.a is null
     or (not coalesce((value->>'pending')::boolean, false) and (value->>'a')::numeric < r.b and r.a < (value->>'b')::numeric)
    )
 loop
  ids := ids || jsonb_build_array(t->>'id');
 end loop;

 if jsonb_array_length(ids) > 0 then
  if clear_shifts then
   select coalesce(jsonb_agg(x), '[]'::jsonb) into kept_shifts
   from jsonb_array_elements(s->'shifts') x
   where not (ids @> jsonb_build_array(x->>'id'));

   select coalesce(jsonb_agg(q), '[]'::jsonb) into requests
   from jsonb_array_elements(requests) q
   where not (ids @> jsonb_build_array(q->>'id'));

   s := s || jsonb_build_object('shifts', kept_shifts, 'requests', requests);
   perform tl.save_week(r.room_id, w, s);
   ids := '[]'::jsonb;
  else
   for t in select value from jsonb_array_elements(s->'shifts') where ids @> jsonb_build_array(value->>'id') loop
    if not exists(select 1 from jsonb_array_elements(requests) q where q->>'id' = t->>'id' and q->>'state' in ('open', 'offered')) then
     select coalesce(jsonb_agg(q), '[]'::jsonb) into requests from jsonb_array_elements(requests) q where q->>'id' <> t->>'id';
     requests := requests || jsonb_build_array(jsonb_build_object('id', t->>'id', 'owner', r.person_id, 'state', 'open', 'to', '', 'declined', '[]'::jsonb));
    end if;
   end loop;
   s := jsonb_set(s, '{requests}', requests);
   perform tl.save_week(r.room_id, w, s);
  end if;
 end if;

 update tl.time_off
 set state = case when jsonb_array_length(ids) = 0 then 'approved' else 'covering' end,
     shift_ids = ids
 where id = r.id;
end $$;

create or replace function tl.admin_set_leave(
 rid uuid,
 pid text,
 start_day date,
 end_day date,
 la numeric,
 lb numeric,
 rsn text,
 clear_shifts boolean default true
) returns void language plpgsql set search_path = '' as $$
declare
 base_s jsonb;
 ws jsonb;
 cur_day date;
 w date;
 d_idx int;
 t jsonb;
 kept_shifts jsonb;
 reqs jsonb;
 ids jsonb;
begin
 select data into base_s from tl.rooms where id = rid for update;
 if base_s is null or not exists(select 1 from jsonb_array_elements(base_s->'people') p where p->>'id' = pid) then
  raise exception 'Empleado no encontrado';
 end if;
 if start_day is null or end_day is null or end_day < start_day or (end_day - start_day) > 60 then
  raise exception 'El rango de fechas del permiso debe ser de 1 a 61 días.';
 end if;
 if length(coalesce(rsn, '')) > 300 or not ((la is null and lb is null) or (la >= 0 and lb <= 24 and la < lb)) then
  raise exception 'Revisa el horario y el motivo del permiso.';
 end if;

 cur_day := start_day;
 while cur_day <= end_day loop
  w := date_trunc('week', cur_day)::date;
  d_idx := cur_day - w;
  ws := tl.week_state(rid, base_s, w);
  ids := '[]'::jsonb;

  for t in
   select value from jsonb_array_elements(ws->'shifts')
   where value->>'p' = pid and (value->>'d')::int = d_idx
     and (
      la is null
      or coalesce((value->>'pending')::boolean, false)
      or ((value->>'a')::numeric < lb and la < (value->>'b')::numeric)
     )
  loop
   ids := ids || jsonb_build_array(t->>'id');
  end loop;

  if jsonb_array_length(ids) > 0 then
   if clear_shifts then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into kept_shifts
    from jsonb_array_elements(ws->'shifts') x
    where not (ids @> jsonb_build_array(x->>'id'));

    select coalesce(jsonb_agg(q), '[]'::jsonb) into reqs
    from jsonb_array_elements(ws->'requests') q
    where not (ids @> jsonb_build_array(q->>'id'));

    ws := ws || jsonb_build_object('shifts', kept_shifts, 'requests', reqs);
    perform tl.save_week(rid, w, ws);
    ids := '[]'::jsonb;
   else
    reqs := ws->'requests';
    for t in select value from jsonb_array_elements(ws->'shifts') where ids @> jsonb_build_array(value->>'id') loop
     if not exists(select 1 from jsonb_array_elements(reqs) q where q->>'id' = t->>'id' and q->>'state' in ('open', 'offered')) then
      select coalesce(jsonb_agg(q), '[]'::jsonb) into reqs from jsonb_array_elements(reqs) q where q->>'id' <> t->>'id';
      reqs := reqs || jsonb_build_array(jsonb_build_object('id', t->>'id', 'owner', pid, 'state', 'open', 'to', '', 'declined', '[]'::jsonb));
     end if;
    end loop;
    ws := jsonb_set(ws, '{requests}', reqs);
    perform tl.save_week(rid, w, ws);
   end if;
  end if;

  insert into tl.time_off(room_id, person_id, day, a, b, reason, state, shift_ids)
  values (
   rid,
   pid,
   cur_day,
   la,
   lb,
   coalesce(rsn, ''),
   case when jsonb_array_length(ids) = 0 then 'approved' else 'covering' end,
   ids
  )
  on conflict (room_id, person_id, day)
  do update set
   a = excluded.a,
   b = excluded.b,
   reason = excluded.reason,
   state = excluded.state,
   shift_ids = excluded.shift_ids,
   created_at = now();

  cur_day := cur_day + 1;
 end loop;
end $$;

create or replace function tl.admin_delete_leave(rid uuid, leave_id uuid)
returns void language plpgsql set search_path = '' as $$
declare r tl.time_off; base_s jsonb; w date; ws jsonb; reqs jsonb;
begin
 select data into base_s from tl.rooms where id = rid for update;
 delete from tl.time_off where id = leave_id and room_id = rid returning * into r;
 if r.id is null then raise exception 'Permiso no encontrado'; end if;
 if jsonb_array_length(r.shift_ids) > 0 then
  w := date_trunc('week', r.day)::date;
  ws := tl.week_state(rid, base_s, w);
  select coalesce(jsonb_agg(q), '[]'::jsonb) into reqs
  from jsonb_array_elements(ws->'requests') q
  where not (r.shift_ids @> jsonb_build_array(q->>'id') and q->>'state' in ('open', 'offered'));
  perform tl.save_week(rid, w, jsonb_set(ws, '{requests}', reqs));
 end if;
end $$;

create or replace function public.tl_worker_access(session_token text, op text default 'read', args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 credential tl.worker_sessions;
 person jsonb;
 s jsonb;
 k jsonb;
 rid uuid;
 w date;
 requested date;
 end_day date;
 cur_day date;
 req tl.time_off;
 la numeric;
 lb numeric;
begin
 select sess.* into credential
 from tl.worker_sessions sess
 join tl.employee_pins pin on pin.room_id = sess.room_id and pin.person_id = sess.person_id and pin.active
 join tl.workspace ws on ws.room_id = sess.room_id
 where sess.token_hash = extensions.digest(session_token, 'sha256') and sess.expires_at > now();

 if credential.token_hash is null then raise exception 'Tu acceso de empleado venció. Ingresa de nuevo con tu PIN.'; end if;
 rid := credential.room_id;
 if op = 'logout' then delete from tl.worker_sessions where token_hash = credential.token_hash; return jsonb_build_object('ok', true); end if;

 select data, keys into s, k from tl.rooms where id = rid for update;
 select p into person from jsonb_array_elements(s->'people') p where p->>'id' = credential.person_id;
 if person is null then raise exception 'Tu acceso de empleado venció. Ingresa de nuevo con tu PIN.'; end if;

 w := coalesce((args->>'week_start')::date, date_trunc('week', timezone('America/Guayaquil', now()))::date);
 if extract(isodow from w) <> 1 then raise exception 'Selecciona una semana válida'; end if;

 if op = 'leave' then
  requested := (args->>'day')::date;
  end_day := coalesce(nullif(args->>'end_day', '')::date, requested);
  la := case when nullif(args->>'a', '') is not null then (args->>'a')::numeric else null end;
  lb := case when nullif(args->>'b', '') is not null then (args->>'b')::numeric else null end;

  if requested is null or end_day < requested or (end_day - requested) > 30
   or requested < timezone('America/Guayaquil', now())::date
   or end_day > timezone('America/Guayaquil', now())::date + 365
   or length(coalesce(args->>'reason', '')) > 300
   or not ((la is null and lb is null) or (la >= 0 and lb <= 24 and la < lb)) then
   raise exception 'Revisa las fechas (máximo 31 días), el horario y el motivo del permiso.';
  end if;

  if exists(
   select 1 from tl.time_off
   where room_id = rid and person_id = credential.person_id
     and day between requested and end_day
     and state not in ('denied', 'cancelled')
  ) then
   raise exception 'Ya tienes un permiso activo o pendiente en esas fechas.';
  end if;

  cur_day := requested;
  while cur_day <= end_day loop
   insert into tl.time_off(room_id, person_id, day, a, b, reason)
   values (rid, credential.person_id, cur_day, la, lb, coalesce(args->>'reason', ''))
   on conflict (room_id, person_id, day)
   do update set state = 'pending', a = excluded.a, b = excluded.b, reason = excluded.reason, shift_ids = '[]'::jsonb, created_at = now()
   where tl.time_off.state in ('denied', 'cancelled')
   returning * into req;
   cur_day := cur_day + 1;
  end loop;
 elsif op = 'cancel' then
  update tl.time_off set state = 'cancelled'
  where id = (args->>'id')::uuid and room_id = rid and person_id = credential.person_id and state = 'pending'
  returning * into req;
  if req.id is null then raise exception 'Solo puedes retirar solicitudes pendientes.'; end if;
 elsif op in ('accept', 'decline') then
  perform public.tl_action(rid, (k->>credential.person_id)::uuid, op, jsonb_build_object('shift', args->>'shift'), w);
 elsif op <> 'read' then
  raise exception 'Acción no permitida para empleados.';
 end if;

 s := tl.week_state(rid, (select data from tl.rooms where id = rid), w);
 return jsonb_build_object(
  'employee', jsonb_build_object('id', person->>'id', 'name', person->>'name'),
  'week_start', w,
  'shifts', coalesce((select jsonb_agg(t order by (t->>'d')::int, (t->>'a')::numeric) from jsonb_array_elements(s->'shifts') t where t->>'p' = credential.person_id), '[]'::jsonb),
  'requests', tl.leave_list(rid, credential.person_id),
  'offers', coalesce((select jsonb_agg(jsonb_build_object('id', r->>'id', 'd', t->'d', 'a', t->'a', 'b', t->'b', 'sec', t->'sec')) from jsonb_array_elements(s->'requests') r join lateral jsonb_array_elements(s->'shifts') t on t->>'id' = r->>'id' where r->>'to' = credential.person_id and r->>'state' = 'offered'), '[]'::jsonb)
 );
end $$;

create or replace function public.tl_manage(room uuid, token uuid, op text, args jsonb, week_start date default '2026-12-07')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 s jsonb; k jsonb; rec jsonb; idx int;
 pid text := args->>'id'; nm text := trim(args->>'name');
 sec jsonb; col text;
 slots jsonb; wslots jsonb := '[]'::jsonb; tmpls jsonb := '[]'::jsonb;
 min_v int; a_v numeric; b_v numeric;
begin
 select data, keys into s, k from tl.rooms where id = room for update;
 if token is null or k is null or token::text is distinct from k->>'admin' then raise exception 'Se requiere acceso de encargado'; end if;
 sec := coalesce(s->'sections', '[{"name":"Cajeros","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Barreros","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Cocina","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Apoyo","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Heladores","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Anfitriones","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]}]'::jsonb);

 if op = 'section' then
  if jsonb_typeof(args->'slots') = 'array' and jsonb_array_length(args->'slots') between 1 and 8 then
   slots := args->'slots';
  else
   slots := jsonb_build_array(jsonb_build_object('a', (args->>'a')::numeric, 'b', (args->>'b')::numeric, 'min', (args->>'min')::int));
  end if;

  if jsonb_typeof(args->'weekendSlots') = 'array' and jsonb_array_length(args->'weekendSlots') > 0 then
   if jsonb_array_length(args->'weekendSlots') > 8
    or exists(select 1 from jsonb_array_elements(args->'weekendSlots') sl where not coalesce((sl->>'min')::int between 1 and 50 and (sl->>'a')::numeric >= 0 and (sl->>'b')::numeric <= 24 and (sl->>'a')::numeric < (sl->>'b')::numeric, false)) then
    raise exception 'Tramos de fin de semana inválidos';
   end if;
   wslots := args->'weekendSlots';
  end if;

  if jsonb_typeof(args->'templates') = 'array' and jsonb_array_length(args->'templates') > 0 then
   if jsonb_array_length(args->'templates') > 12
    or exists(select 1 from jsonb_array_elements(args->'templates') tp where not coalesce(length(trim(coalesce(tp->>'name', ''))) between 1 and 28 and (tp->>'a')::numeric >= 0 and (tp->>'b')::numeric <= 24 and (tp->>'a')::numeric < (tp->>'b')::numeric, false)) then
    raise exception 'Plantillas de turno inválidas';
   end if;
   select coalesce(jsonb_agg(jsonb_build_object('name', trim(tp->>'name'), 'a', (tp->>'a')::numeric, 'b', (tp->>'b')::numeric)), '[]'::jsonb)
   into tmpls from jsonb_array_elements(args->'templates') tp;
  end if;

  if not coalesce(nm ~ '^[[:alnum:] ÁÉÍÓÚáéíóúÑñÜü_-]{1,32}$' and jsonb_array_length(args->'days') between 1 and 7, false)
   or exists(select 1 from jsonb_array_elements_text(args->'days') v where v::int not between 0 and 6)
   or exists(select 1 from jsonb_array_elements(slots) sl where not coalesce((sl->>'min')::int between 1 and 50 and (sl->>'a')::numeric >= 0 and (sl->>'b')::numeric <= 24 and (sl->>'a')::numeric < (sl->>'b')::numeric, false)) then
   raise exception 'Configuración de sección inválida';
  end if;

  select min((sl->>'a')::numeric), max((sl->>'b')::numeric), max((sl->>'min')::int)
  into a_v, b_v, min_v
  from (
   select value sl from jsonb_array_elements(slots)
   union all
   select value sl from jsonb_array_elements(wslots)
  ) all_slots;

  select n - 1 into idx from jsonb_array_elements(sec) with ordinality z(x, n) where lower(x->>'name') = lower(nm);
  if idx is null and jsonb_array_length(sec) >= 24 then raise exception 'Máximo 24 secciones'; end if;
  col := case when coalesce(args->>'color', '') ~ '^#[0-9a-fA-F]{6}$' then lower(args->>'color') else coalesce(sec->idx->>'color', '') end;

  rec := jsonb_build_object(
   'name', coalesce(sec->idx->>'name', nm),
   'min', min_v,
   'a', a_v,
   'b', b_v,
   'days', args->'days',
   'slots', slots,
   'weekendSlots', wslots,
   'templates', tmpls,
   'relay', coalesce((args->>'relay')::boolean, false)
  );
  if col <> '' then rec := rec || jsonb_build_object('color', col); end if;
  sec := case when idx is null then sec || jsonb_build_array(rec) else jsonb_set(sec, array[idx::text], rec) end;

 elsif op = 'employee' then
  if not coalesce(length(nm) between 1 and 50 and args->>'contract' in ('PT', '75', 'FT') and jsonb_array_length(args->'skills') between 1 and 24, false)
   or exists(select 1 from jsonb_array_elements_text(args->'skills') skill where not exists(select 1 from jsonb_array_elements(sec) x where x->>'name' = skill)) then
   raise exception 'Revisa nombre, contrato y secciones';
  end if;
  if pid = '' then
   if jsonb_array_length(s->'people') >= 80 then raise exception 'Máximo 80 empleados'; end if;
   pid := gen_random_uuid()::text; k := k || jsonb_build_object(pid, gen_random_uuid());
  else
   select n - 1 into idx from jsonb_array_elements(s->'people') with ordinality z(x, n) where x->>'id' = pid;
   if idx is null then raise exception 'Empleado inexistente'; end if;
  end if;
  rec := jsonb_build_object('id', pid, 'name', nm, 'contract', args->>'contract', 'skills', args->'skills');
  if idx is null then s := jsonb_set(s, '{people}', s->'people' || jsonb_build_array(rec));
  else s := jsonb_set(s, array['people', idx::text], rec); end if;
 else
  raise exception 'Operación inválida';
 end if;

 s := jsonb_set(s, '{sections}', sec);
 update tl.rooms set data = s, keys = k where id = room;
 return tl.view_state(tl.week_state(room, s, week_start), k, 'admin');
end $$;

create or replace function public.tl_action(room uuid, token uuid, op text default 'read', args jsonb default '{}', week_start date default '2026-12-07')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 base_s jsonb; s jsonb; k jsonb; actor text; t jsonb; req jsonb;
 ix int; sx int; target text := args->>'person';
 c jsonb; rr jsonb; src_s jsonb; class_owner text;
 buf numeric; extra_h int; extra_d boolean; extra_len boolean;
 is_pend boolean; note_txt text; is_locked boolean;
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
  if not coalesce((rr->>'minH')::int between 0 and (rr->>'maxH')::int and (rr->>'maxH')::int between 1 and 80 and (rr->>'minD')::int between 1 and (rr->>'maxD')::int and (rr->>'maxD')::int <= 7 and jsonb_array_length(rr->'lengths') between 1 and 12, false)
   or exists(select 1 from jsonb_array_elements_text(rr->'lengths') v where v::int not between 1 and 12) then
   raise exception 'Revisa los límites del contrato';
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
  is_pend := coalesce((args->>'pending')::boolean, false);
  note_txt := left(trim(coalesce(args->>'note', '')), 24);
  is_locked := coalesce((args->>'locked')::boolean, false);
  t := jsonb_strip_nulls(jsonb_build_object(
   'id', gen_random_uuid(),
   'sec', args->>'section',
   'a', case when is_pend then 0 else (args->>'a')::numeric end,
   'b', case when is_pend then 0 else (args->>'b')::numeric end,
   'd', (args->>'d')::int,
   'p', target,
   'pending', case when is_pend then true else null end,
   'note', nullif(note_txt, ''),
   'locked', case when is_locked then true else null end
  ));
  if not coalesce((t->>'d')::int between 0 and 6 and tl.can_assign_manual(s, target, t), false) or jsonb_array_length(s->'shifts') >= 300 then
   raise exception 'El turno choca con otro turno/permiso del mismo día o la sección no corresponde';
  end if;
  s := jsonb_set(s, '{shifts}', s->'shifts' || jsonb_build_array(t));
  perform tl.save_week(room, week_start, s);
 elsif op = 'edit_shift' and actor = 'admin' and t is not null then
  is_pend := coalesce((args->>'pending')::boolean, coalesce((t->>'pending')::boolean, false));
  note_txt := case when args ? 'note' then left(trim(coalesce(args->>'note', '')), 24) else coalesce(t->>'note', '') end;
  is_locked := case when args ? 'locked' then coalesce((args->>'locked')::boolean, false) else coalesce((t->>'locked')::boolean, false) end;
  t := jsonb_strip_nulls((t - 'pending' - 'note' - 'locked' - 'exception') || jsonb_build_object(
   'sec', coalesce(args->>'section', t->>'sec'),
   'a', case when is_pend then 0 else (args->>'a')::numeric end,
   'b', case when is_pend then 0 else (args->>'b')::numeric end,
   'd', coalesce((args->>'d')::int, (t->>'d')::int),
   'pending', case when is_pend then true else null end,
   'note', nullif(note_txt, ''),
   'locked', case when is_locked then true else null end
  ));
  if not coalesce((t->>'d')::int between 0 and 6 and tl.can_assign_manual(s, t->>'p', t), false) then
   raise exception 'El turno editado choca con otro turno o permiso del mismo día';
  end if;
  s := jsonb_set(s, array['shifts', sx::text], t);
  perform tl.save_week(room, week_start, s);
 elsif op = 'remove_shift' and actor = 'admin' and t is not null then
  select coalesce(jsonb_agg(x), '[]'::jsonb) into c from jsonb_array_elements(s->'shifts') x where x->>'id' <> t->>'id';
  s := jsonb_set(s, '{shifts}', c);
  select coalesce(jsonb_agg(x), '[]'::jsonb) into rr from jsonb_array_elements(s->'requests') x where x->>'id' <> t->>'id';
  s := jsonb_set(s, '{requests}', rr);
  perform tl.save_week(room, week_start, s);
 elsif op = 'copy_week' and actor = 'admin' then
  src_s := tl.week_state(room, base_s, (args->>'from_week')::date);
  select coalesce(jsonb_agg(x || jsonb_build_object('id', gen_random_uuid())), '[]'::jsonb) into c from jsonb_array_elements(src_s->'shifts') x;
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
  t := jsonb_strip_nulls(jsonb_build_object(
   'id', gen_random_uuid(),
   'sec', t->>'sec',
   'p', t->>'p',
   'd', (t->>'d')::int,
   'a', (t->>'a')::numeric,
   'b', (t->>'b')::numeric,
   'exception', nullif(left(trim(coalesce(t->>'exception', '')), 80), '')
  ));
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
 base_s jsonb;
 s jsonb;
 k jsonb;
 temp_s jsonb;
 t jsonb;
 prev jsonb;
 clean_id text;
 is_pend boolean;
 clean_shifts jsonb := '[]'::jsonb;
 kept_reqs jsonb;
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

 -- Todo turno con candado (locked) o pendiente existente debe conservarse intacto.
 if exists(
  select 1 from jsonb_array_elements(s->'shifts') old_t
  where (coalesce((old_t->>'locked')::boolean, false) or coalesce((old_t->>'pending')::boolean, false))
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
  raise exception 'No se pueden mover turnos bloqueados con candado ni turnos PENDIENTE en automático.';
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
  is_pend := coalesce((t->>'pending')::boolean, false);
  t := jsonb_strip_nulls(jsonb_build_object(
   'id', clean_id,
   'sec', t->>'sec',
   'p', t->>'p',
   'd', (t->>'d')::int,
   'a', case when is_pend then 0 else (t->>'a')::numeric end,
   'b', case when is_pend then 0 else (t->>'b')::numeric end,
   'pending', case when is_pend then true else null end,
   'note', nullif(left(trim(coalesce(t->>'note', '')), 24), ''),
   'locked', case when coalesce((t->>'locked')::boolean, false) then true else null end,
   'exception', nullif(left(trim(coalesce(t->>'exception', '')), 80), '')
  ));

  if not coalesce((t->>'d')::int between 0 and 6 and tl.can_assign_manual(temp_s, t->>'p', t), false) then
   raise exception 'El reacomodo contiene un cruce de turnos o permisos en %.', coalesce(t->>'p', '');
  end if;

  -- Si es un turno nuevo o modificado respecto al estado previo, exigir Nivel 0 (sin solapar ocupaciones fijas).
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
 rid uuid;
 secret uuid;
 result jsonb;
 pin_code text;
 pin_enabled boolean;
 la numeric;
 lb numeric;
 start_d date;
 end_d date;
 lid text;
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
 elsif op in ('employee', 'section') then
  result := public.tl_manage(rid, secret, op, args, week_start);
 elsif op = 'image' then
  return to_jsonb(public.tl_class_image(rid, secret, args->>'op', args->>'payload', args->>'person'));
 elsif op in ('read', 'leave', 'offer', 'deny', 'accept', 'decline', 'classes', 'rule', 'settings', 'assign', 'edit_shift', 'remove_shift', 'copy_week', 'publish_week') then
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
revoke all on function public.tl_worker_access(text, text, jsonb) from public;
grant execute on function public.tl_worker_access(text, text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
