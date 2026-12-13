-- Fase 3: permisos por franja horaria (a, b opcionales en tl.time_off) y margen configurable entre clase y turno (classBuffer).
alter table tl.time_off add column if not exists a numeric, add column if not exists b numeric;
alter table tl.time_off drop constraint if exists time_off_hours_chk;
alter table tl.time_off add constraint time_off_hours_chk check ((a is null and b is null) or (a >= 0 and b <= 24 and a < b));

create or replace function tl.leave_list(rid uuid,pid text default null) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'person',r.person_id,'day',r.day,'a',r.a,'b',r.b,'reason',r.reason,'state',tl.off_status(r),'created_at',r.created_at) order by r.day),'[]'::jsonb)
 from tl.time_off r where r.room_id=rid and (pid is null or person_id=pid)
$$;

create or replace function tl.week_state(rid uuid,s jsonb,w date) returns jsonb language sql stable set search_path='' as $$
 select coalesce(
 (select s||jsonb_build_object('shifts',wk.shifts,'requests',wk.requests) from tl.weeks wk where wk.room_id=rid and wk.week_start=w),
 case when w=date '2026-12-07' then s else s||jsonb_build_object('shifts','[]'::jsonb,'requests','[]'::jsonb) end
 )||jsonb_build_object('time_off',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('p',person_id,'d',day-w,'a',a,'b',b))) from tl.time_off where room_id=rid and day>=w and day<w+7 and state in ('covering','approved')),'[]'::jsonb))
$$;

create or replace function tl.fits(s jsonb, pid text, t jsonb) returns boolean language sql stable set search_path='' as $$
 with person as (select p from jsonb_array_elements(s->'people') p where p->>'id'=pid),
 rules as (select s->'rules'->(p->>'contract') r,p from person),
 assigned as (select x from jsonb_array_elements(s->'shifts') x where x->>'p'=pid and x->>'id'<>t->>'id'),
 blocks as (select x from assigned union all select c from jsonb_array_elements(s->'classes') c where c->>'p'=pid
 union all select y from jsonb_array_elements(s->'requests') req join lateral jsonb_array_elements(s->'shifts') y on y->>'id'=req->>'id' where req->>'owner'=pid and req->>'state'='accepted'),
 week as (select x from assigned union all select t),
 totals as (select sum((x->>'b')::numeric-(x->>'a')::numeric) h,count(distinct x->>'d') d from week)
 select coalesce((select (p->'skills') ? (t->>'sec')
  and not exists(
   select from jsonb_array_elements(coalesce(s->'time_off','[]'::jsonb)) leave_day
   where leave_day->>'p'=pid and leave_day->>'d'=t->>'d'
     and (not (leave_day ? 'a') or ((leave_day->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (leave_day->>'b')::numeric))
  )
  and not exists(select from blocks where x->>'d'=t->>'d' and (x->>'a')::numeric<(t->>'b')::numeric and (t->>'a')::numeric<(x->>'b')::numeric)
  and h<=(r->>'maxH')::int and d<=(r->>'maxD')::int
  and (r->'lengths') @> jsonb_build_array((t->>'b')::numeric-(t->>'a')::numeric)
  from rules,totals),false)
$$;

create or replace function tl.can_assign_manual(s jsonb, pid text, t jsonb) returns boolean language sql stable set search_path='' as $$
 with person as (select p from jsonb_array_elements(s->'people') p where p->>'id'=pid),
 assigned as (select x from jsonb_array_elements(s->'shifts') x where x->>'p'=pid and x->>'id'<>t->>'id')
 select coalesce((
  select (p->'skills') ? (t->>'sec')
   and not exists(
    select from jsonb_array_elements(coalesce(s->'time_off','[]'::jsonb)) leave_day
    where leave_day->>'p'=pid and leave_day->>'d'=t->>'d'
      and (not (leave_day ? 'a') or ((leave_day->>'a')::numeric < (t->>'b')::numeric and (t->>'a')::numeric < (leave_day->>'b')::numeric))
   )
   and (t->>'a')::numeric < (t->>'b')::numeric
   and not exists(
    select 1 from assigned
    where x->>'d'=t->>'d'
      and (x->>'a')::numeric < (t->>'b')::numeric
      and (t->>'a')::numeric < (x->>'b')::numeric
   )
  from person
 ), false)
$$;

create or replace function tl.decide_leave(request_id uuid,decision text) returns void language plpgsql set search_path='' as $$
declare r tl.time_off;s jsonb;roomkey uuid;w date;t jsonb;ids jsonb:='[]';requests jsonb;
begin
 select r1.* into r from tl.time_off r1 join tl.workspace ws on ws.room_id=r1.room_id where r1.id=request_id;
 if r.id is null then raise exception 'Solicitud no encontrada';end if;
 select data,(keys->>'admin')::uuid into s,roomkey from tl.rooms where id=r.room_id for update;
 select * into r from tl.time_off where id=request_id for update;
 if r.state<>'pending' then raise exception 'La solicitud ya fue atendida. Actualiza Coberturas.';end if;
 if decision='deny' then update tl.time_off set state='denied' where id=r.id;return;end if;
 if decision<>'approve' then raise exception 'Decisión inválida';end if;
 w:=date_trunc('week',r.day)::date;s:=tl.week_state(r.room_id,s,w);requests:=s->'requests';
 for t in select value from jsonb_array_elements(s->'shifts')
  where value->>'p'=r.person_id and (value->>'d')::int=r.day-w
    and (r.a is null or ((value->>'a')::numeric < r.b and r.a < (value->>'b')::numeric))
 loop
  ids:=ids||jsonb_build_array(t->>'id');
  if not exists(select from jsonb_array_elements(requests) q where q->>'id'=t->>'id' and q->>'state' in ('open','offered')) then
   select coalesce(jsonb_agg(q),'[]') into requests from jsonb_array_elements(requests) q where q->>'id'<>t->>'id';
   requests:=requests||jsonb_build_array(jsonb_build_object('id',t->>'id','owner',r.person_id,'state','open','to','','declined','[]'::jsonb));
  end if;
 end loop;
 s:=jsonb_set(s,'{requests}',requests);perform tl.save_week(r.room_id,w,s);
 update tl.time_off set state=case when jsonb_array_length(ids)=0 then 'approved' else 'covering' end,shift_ids=ids where id=r.id;
end $$;

create or replace function public.tl_worker_access(session_token text,op text default 'read',args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare credential tl.worker_sessions;person jsonb;s jsonb;k jsonb;rid uuid;w date;requested date;req tl.time_off; la numeric; lb numeric;
begin
 select sess.* into credential from tl.worker_sessions sess join tl.employee_pins pin on pin.room_id=sess.room_id and pin.person_id=sess.person_id and pin.active
 join tl.workspace ws on ws.room_id=sess.room_id
 where sess.token_hash=extensions.digest(session_token,'sha256') and sess.expires_at>now();
 if credential.token_hash is null then raise exception 'Tu acceso de empleado venció. Ingresa de nuevo con tu PIN.';end if;
 rid:=credential.room_id;
 if op='logout' then delete from tl.worker_sessions where token_hash=credential.token_hash;return jsonb_build_object('ok',true);end if;
 select data,keys into s,k from tl.rooms where id=rid for update;
 select p into person from jsonb_array_elements(s->'people') p where p->>'id'=credential.person_id;
 if person is null then raise exception 'Tu acceso de empleado venció. Ingresa de nuevo con tu PIN.';end if;
 w:=coalesce((args->>'week_start')::date,date_trunc('week',timezone('America/Guayaquil',now()))::date);
 if extract(isodow from w)<>1 then raise exception 'Selecciona una semana válida';end if;
 if op='leave' then
  requested:=(args->>'day')::date;
  la:=case when nullif(args->>'a','') is not null then (args->>'a')::numeric else null end;
  lb:=case when nullif(args->>'b','') is not null then (args->>'b')::numeric else null end;
  if requested is null or requested<timezone('America/Guayaquil',now())::date or requested>timezone('America/Guayaquil',now())::date+365 or length(coalesce(args->>'reason',''))>300
   or not ((la is null and lb is null) or (la>=0 and lb<=24 and la<lb)) then
   raise exception 'Revisa la fecha, el horario y el motivo del permiso.';
  end if;
  insert into tl.time_off(room_id,person_id,day,a,b,reason) values(rid,credential.person_id,requested,la,lb,coalesce(args->>'reason',''))
  on conflict(room_id,person_id,day) do update set state='pending',a=excluded.a,b=excluded.b,reason=excluded.reason,shift_ids='[]',created_at=now()
  where tl.time_off.state in ('denied','cancelled') returning * into req;
  if req.id is null then raise exception 'Ya tienes un permiso solicitado para esa fecha.';end if;
 elsif op='cancel' then
  update tl.time_off set state='cancelled' where id=(args->>'id')::uuid and room_id=rid and person_id=credential.person_id and state='pending' returning * into req;
  if req.id is null then raise exception 'Solo puedes retirar solicitudes pendientes.';end if;
 elsif op in ('accept','decline') then
  perform public.tl_action(rid,(k->>credential.person_id)::uuid,op,jsonb_build_object('shift',args->>'shift'),w);
 elsif op<>'read' then raise exception 'Acción no permitida para empleados.';end if;
 s:=tl.week_state(rid,(select data from tl.rooms where id=rid),w);
 return jsonb_build_object('employee',jsonb_build_object('id',person->>'id','name',person->>'name'),'week_start',w,
 'shifts',coalesce((select jsonb_agg(t order by (t->>'d')::int,(t->>'a')::numeric) from jsonb_array_elements(s->'shifts') t where t->>'p'=credential.person_id),'[]'::jsonb),
 'requests',tl.leave_list(rid,credential.person_id),
 'offers',coalesce((select jsonb_agg(jsonb_build_object('id',r->>'id','d',t->'d','a',t->'a','b',t->'b','sec',t->'sec')) from jsonb_array_elements(s->'requests') r join lateral jsonb_array_elements(s->'shifts') t on t->>'id'=r->>'id' where r->>'to'=credential.person_id and r->>'state'='offered'),'[]'::jsonb));
end $$;

create or replace function public.tl_action(room uuid, token uuid, op text default 'read', args jsonb default '{}', week_start date default '2026-12-07') returns jsonb language plpgsql security definer set search_path='' as $$
declare base_s jsonb; s jsonb; k jsonb; actor text; t jsonb; req jsonb; ix int; sx int; target text:=args->>'person'; c jsonb; rr jsonb; src_s jsonb; class_owner text; buf numeric;
begin
 if op='read' then select data,keys into base_s,k from tl.rooms where id=room;
 else select data,keys into base_s,k from tl.rooms where id=room for update; end if;
 select key into actor from jsonb_each_text(k) where value=token::text;
 if actor is null then raise exception 'Enlace inválido o caducado'; end if;
 s:=tl.week_state(room,base_s,week_start);
 select x,n-1 into t,sx from jsonb_array_elements(s->'shifts') with ordinality z(x,n) where x->>'id'=args->>'shift';
 select x,n-1 into req,ix from jsonb_array_elements(s->'requests') with ordinality z(x,n) where x->>'id'=args->>'shift';
 if op='leave' and actor=t->>'p' and req is null then
  s:=jsonb_set(s,'{requests}',s->'requests'||jsonb_build_array(jsonb_build_object('id',t->>'id','owner',actor,'state','open','to','','declined','[]'::jsonb)));
  perform tl.save_week(room,week_start,s);
 elsif op='offer' and actor='admin' and req->>'state' in ('open','offered') and target<>t->>'p' and not ((req->'declined') ? target) and tl.fits(s,target,t) then
  s:=jsonb_set(s,array['requests',ix::text],req||jsonb_build_object('state','offered','to',target));
  perform tl.save_week(room,week_start,s);
 elsif op='deny' and actor='admin' and req->>'state' in ('open','offered') then
  s:=jsonb_set(s,array['requests',ix::text],req||jsonb_build_object('state','denied','to',''));
  perform tl.save_week(room,week_start,s);
 elsif op in ('accept','decline') and req->>'to'=actor and req->>'state'='offered' then
  if op='accept' then
   if not tl.fits(s,actor,t) then raise exception 'Tu disponibilidad cambió. Rechaza la oferta para pedir otra cobertura.'; end if;
   s:=jsonb_set(s,array['shifts',sx::text,'p'],to_jsonb(actor));
   req:=req||jsonb_build_object('state','accepted');
  else req:=req||jsonb_build_object('state','open','to','','declined',req->'declined'||to_jsonb(actor));end if;
  s:=jsonb_set(s,array['requests',ix::text],req);
  perform tl.save_week(room,week_start,s);
 elsif op='classes' and jsonb_typeof(args->'blocks')='array' and jsonb_array_length(args->'blocks')<=100 then
  class_owner:=case when actor='admin' then coalesce(nullif(target,''),'') else actor end;
  if class_owner='' then raise exception 'Selecciona un empleado'; end if;
  for c in select value from jsonb_array_elements(args->'blocks') loop
   if not (c ?& array['d','a','b']) or not coalesce((c->>'d')::int between 0 and 6 and (c->>'a')::numeric>=0 and (c->>'b')::numeric<=24 and (c->>'a')::numeric<(c->>'b')::numeric,false) then raise exception 'Horario de clase inválido'; end if;
  end loop;
  select coalesce(jsonb_agg(z),'[]') into c from (select x z from jsonb_array_elements(base_s->'classes') x where x->>'p'<>class_owner union all select jsonb_build_object('p',class_owner,'d',(x->>'d')::int,'a',(x->>'a')::numeric,'b',(x->>'b')::numeric) from jsonb_array_elements(args->'blocks') x) allrows;
  base_s:=jsonb_set(base_s,'{classes}',c);
  update tl.rooms set data=base_s where id=room;
  s:=tl.week_state(room,base_s,week_start);
 elsif op='rule' and actor='admin' and args->>'contract' in ('PT','75','FT') then
  rr:=args->'rule';
  if not coalesce((rr->>'minH')::int between 0 and (rr->>'maxH')::int and (rr->>'maxH')::int between 1 and 80 and (rr->>'minD')::int between 1 and (rr->>'maxD')::int and (rr->>'maxD')::int<=7 and jsonb_array_length(rr->'lengths') between 1 and 12,false) or exists(select from jsonb_array_elements_text(rr->'lengths') v where v::int not between 1 and 12) then raise exception 'Revisa los límites del contrato';end if;
  base_s:=jsonb_set(base_s,array['rules',args->>'contract'],rr);
  update tl.rooms set data=base_s where id=room;
  s:=tl.week_state(room,base_s,week_start);
 elsif op='settings' and actor='admin' then
  buf:=coalesce((args->>'classBuffer')::numeric,0);
  if buf not in (0,0.5,1) then raise exception 'Margen de clase inválido'; end if;
  base_s:=jsonb_set(base_s,'{classBuffer}',to_jsonb(buf));
  update tl.rooms set data=base_s where id=room;
  s:=tl.week_state(room,base_s,week_start);
 elsif op='assign' and actor='admin' then
  t:=jsonb_build_object('id',gen_random_uuid(),'sec',args->>'section','a',(args->>'a')::numeric,'b',(args->>'b')::numeric,'d',(args->>'d')::int,'p',target);
  if not coalesce((t->>'d')::int between 0 and 6 and (t->>'a')::numeric>=0 and (t->>'b')::numeric<=24 and tl.can_assign_manual(s,target,t),false) or jsonb_array_length(s->'shifts')>=150 then raise exception 'El turno choca con otro turno del mismo día o la sección no corresponde';end if;
  s:=jsonb_set(s,'{shifts}',s->'shifts'||jsonb_build_array(t));
  perform tl.save_week(room,week_start,s);
 elsif op='edit_shift' and actor='admin' and t is not null then
  t:=t||jsonb_build_object('sec',coalesce(args->>'section',t->>'sec'),'a',(args->>'a')::numeric,'b',(args->>'b')::numeric,'d',coalesce((args->>'d')::int,(t->>'d')::int));
  if not coalesce((t->>'d')::int between 0 and 6 and (t->>'a')::numeric>=0 and (t->>'b')::numeric<=24 and tl.can_assign_manual(s,t->>'p',t),false) then raise exception 'El turno editado choca con otro turno del mismo día';end if;
  s:=jsonb_set(s,array['shifts',sx::text],t);
  perform tl.save_week(room,week_start,s);
 elsif op='remove_shift' and actor='admin' and t is not null then
  select coalesce(jsonb_agg(x),'[]'::jsonb) into c from jsonb_array_elements(s->'shifts') x where x->>'id'<>t->>'id';
  s:=jsonb_set(s,'{shifts}',c);
  select coalesce(jsonb_agg(x),'[]'::jsonb) into rr from jsonb_array_elements(s->'requests') x where x->>'id'<>t->>'id';
  s:=jsonb_set(s,'{requests}',rr);
  perform tl.save_week(room,week_start,s);
 elsif op='copy_week' and actor='admin' then
  src_s:=tl.week_state(room,base_s,(args->>'from_week')::date);
  select coalesce(jsonb_agg(x||jsonb_build_object('id',gen_random_uuid())), '[]'::jsonb) into c from jsonb_array_elements(src_s->'shifts') x;
  s:=s||jsonb_build_object('shifts',c,'requests','[]'::jsonb);
  perform tl.save_week(room,week_start,s);
 elsif op<>'read' or op is null then raise exception 'Acción no disponible para este rol o estado'; end if;
 return tl.view_state(s,k,actor);
end $$;

create or replace function public.tl_access(op text default 'read', args jsonb default '{}', week_start date default '2026-12-07')
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.tl_accounts;rid uuid;secret uuid;result jsonb;pin_code text;pin_enabled boolean;
begin
 select * into account from public.tl_accounts where id=auth.uid() and active;
 if account.id is null then raise exception 'Cuenta sin acceso o desactivada';end if;
 if op='account' then return jsonb_build_object('id',account.id,'username',account.username,'role',account.role);end if;
 select w.room_id,(r.keys->>'admin')::uuid into rid,secret from tl.workspace w join tl.rooms r on r.id=w.room_id;
 if op='pin_info' then
  if not exists(select from tl.rooms r cross join lateral jsonb_array_elements(r.data->'people') p where r.id=rid and p->>'id'=args->>'person') then raise exception 'Empleado no encontrado';end if;
  perform tl.seed_employee_pins(rid);
  return (select jsonb_build_object('pin',extensions.pgp_sym_decrypt(pin_cipher,(select key from tl.pin_secret)),'active',active) from tl.employee_pins where room_id=rid and person_id=args->>'person');
 elsif op='pin_set' then
  pin_code:=args->>'pin';pin_enabled:=coalesce((args->>'active')::boolean,true);
  if pin_code is null or pin_code !~ '^[0-9]{6}$' then raise exception 'El PIN debe tener seis dígitos';end if;
  if not exists(select from tl.rooms r cross join lateral jsonb_array_elements(r.data->'people') p where r.id=rid and p->>'id'=args->>'person') then raise exception 'Empleado no encontrado';end if;
  update tl.employee_pins set pin_hash=extensions.crypt(pin_code,extensions.gen_salt('bf',8)),pin_cipher=extensions.pgp_sym_encrypt(pin_code,(select key from tl.pin_secret)),active=pin_enabled where room_id=rid and person_id=args->>'person';
  delete from tl.worker_sessions where room_id=rid and person_id=args->>'person';
  return jsonb_build_object('ok',true);
 elsif op='leave_decide' then
  perform tl.decide_leave((args->>'id')::uuid,args->>'decision');
  result:=public.tl_action(rid,secret,'read','{}',week_start);
 elsif op='adopt_room' and account.role='admin' then
  if not exists(select from tl.rooms where id=(args->>'room')::uuid and keys->>'admin'=args->>'token') then raise exception 'No se pudo recuperar la sala anterior';end if;
  update tl.workspace set room_id=(args->>'room')::uuid;
  return jsonb_build_object('ok',true);
 elsif op='plan' then result:=public.tl_apply_plan(rid,secret,args->'expected',args->'plan',week_start);
 elsif op in ('employee','section') then result:=public.tl_manage(rid,secret,op,args,week_start);
 elsif op='image' then return to_jsonb(public.tl_class_image(rid,secret,args->>'op',args->>'payload',args->>'person'));
 elsif op in ('read','leave','offer','deny','accept','decline','classes','rule','settings','assign','edit_shift','remove_shift','copy_week') then result:=public.tl_action(rid,secret,op,args,week_start);
 else raise exception 'Acción no disponible';end if;
 if op='deny' then
  perform tl.reject_linked_leave(rid,week_start,args->>'shift');
  result:=public.tl_action(rid,secret,'read','{}',week_start);
 end if;
 return (result-'links'-'room'-'key')||jsonb_build_object('leave_requests',tl.leave_list(rid));
end $$;

revoke all on function public.tl_action(uuid,uuid,text,jsonb,date) from public,anon,authenticated;
revoke all on function public.tl_access(text,jsonb,date) from public,anon;
grant execute on function public.tl_access(text,jsonb,date) to authenticated;
notify pgrst, 'reload schema';
