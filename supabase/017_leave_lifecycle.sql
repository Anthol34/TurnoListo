create or replace function tl.off_status(r tl.time_off) returns text language sql stable set search_path='' as $$
 with schedule as (
 select coalesce(w.shifts,case when date_trunc('week',r.day)::date=date '2026-12-07' then rooms.data->'shifts' else '[]'::jsonb end) shifts,
 coalesce(w.requests,case when date_trunc('week',r.day)::date=date '2026-12-07' then rooms.data->'requests' else '[]'::jsonb end) requests
 from tl.rooms rooms left join tl.weeks w on w.room_id=rooms.id and w.week_start=date_trunc('week',r.day)::date where rooms.id=r.room_id)
 select case when r.state='covering' and not exists(
 select from jsonb_array_elements_text(r.shift_ids) id, schedule
 where exists(select from jsonb_array_elements(schedule.shifts) t where t->>'id'=id and t->>'p'=r.person_id)
 and not exists(select from jsonb_array_elements(schedule.requests) q where q->>'id'=id and q->>'state'='accepted')
 ) then 'approved' else r.state end
$$;
create function tl.reject_linked_leave(rid uuid,w date,shift_id text) returns void language plpgsql set search_path='' as $$
declare r tl.time_off;s jsonb;reqs jsonb;
begin
 for r in update tl.time_off set state='denied' where room_id=rid and state='covering' and shift_ids @> jsonb_build_array(shift_id) returning * loop
 s:=tl.week_state(rid,(select data from tl.rooms where id=rid),date_trunc('week',r.day)::date);
 select coalesce(jsonb_agg(case when r.shift_ids @> jsonb_build_array(q->>'id') and q->>'state' in ('open','offered') then q||jsonb_build_object('state','denied','to','') else q end),'[]') into reqs from jsonb_array_elements(s->'requests') q;
 perform tl.save_week(rid,date_trunc('week',r.day)::date,jsonb_set(s,'{requests}',reqs));
 end loop;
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
 -- An administrator may recover a previous browser-owned demo using its original capability.
 if not exists(select from tl.rooms where id=(args->>'room')::uuid and keys->>'admin'=args->>'token') then raise exception 'No se pudo recuperar la sala anterior';end if;
 update tl.workspace set room_id=(args->>'room')::uuid;
 return jsonb_build_object('ok',true);
 elsif op='plan' then result:=public.tl_apply_plan(rid,secret,args->'expected',args->'plan',week_start);
 elsif op in ('employee','section') then result:=public.tl_manage(rid,secret,op,args,week_start);
 elsif op='image' then return to_jsonb(public.tl_class_image(rid,secret,args->>'op',args->>'payload',args->>'person'));
 elsif op in ('read','leave','offer','deny','accept','decline','classes','rule','assign','edit_shift','remove_shift','copy_week') then result:=public.tl_action(rid,secret,op,args,week_start);
 else raise exception 'Acción no disponible';end if;
 if op='deny' then
 perform tl.reject_linked_leave(rid,week_start,args->>'shift');
 result:=public.tl_action(rid,secret,'read','{}',week_start);
 end if;
 return (result-'links'-'room'-'key')||jsonb_build_object('leave_requests',tl.leave_list(rid));
end $$;
revoke all on function public.tl_access(text,jsonb,date) from public,anon;
grant execute on function public.tl_access(text,jsonb,date) to authenticated;
