create table tl.pin_secret (singleton boolean primary key default true check(singleton), key text not null);
insert into tl.pin_secret(key) values(encode(extensions.gen_random_bytes(32),'hex'));
create table tl.employee_pins(
 room_id uuid not null references tl.rooms(id) on delete cascade,
 person_id text not null,
 pin_hash text not null,
 pin_cipher bytea not null,
 active boolean not null default true,
 primary key(room_id,person_id)
);
create table tl.worker_sessions(
 token_hash bytea primary key,
 room_id uuid not null,
 person_id text not null,
 expires_at timestamptz not null,
 foreign key(room_id,person_id) references tl.employee_pins(room_id,person_id) on delete cascade
);
create index worker_expiry on tl.worker_sessions(expires_at);
create table tl.pin_attempts(key text primary key,bucket timestamptz not null,attempts integer not null);
create table tl.time_off(
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references tl.rooms(id) on delete cascade,
 person_id text not null,
 day date not null,
 reason text not null default '' check(length(reason)<=300),
 state text not null default 'pending' check(state in ('pending','covering','approved','denied','cancelled')),
 shift_ids jsonb not null default '[]',
 created_at timestamptz not null default now(),
 unique(room_id,person_id,day)
);
create index leave_queue on tl.time_off(room_id,state,day);
alter table tl.pin_secret enable row level security;
alter table tl.employee_pins enable row level security;
alter table tl.worker_sessions enable row level security;
alter table tl.pin_attempts enable row level security;
alter table tl.time_off enable row level security;

create function tl.seed_employee_pins(rid uuid) returns void language plpgsql set search_path='' as $$
declare p jsonb;code text;secret text;
begin
 select key into secret from tl.pin_secret;
 for p in select value from tl.rooms r cross join lateral jsonb_array_elements(r.data->'people') where r.id=rid loop
 if not exists(select from tl.employee_pins where room_id=rid and person_id=p->>'id') then
 code:=lpad((('x'||encode(extensions.gen_random_bytes(4),'hex'))::bit(32)::bigint%1000000)::text,6,'0');
 insert into tl.employee_pins values(rid,p->>'id',extensions.crypt(code,extensions.gen_salt('bf',8)),extensions.pgp_sym_encrypt(code,secret),true) on conflict do nothing;
 end if;
 end loop;
end $$;
create function tl.sync_employee_pins() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='workspace' then perform tl.seed_employee_pins(new.room_id);else perform tl.seed_employee_pins(new.id);end if;
 return new;
end $$;
create trigger workspace_employee_pins after update of room_id on tl.workspace for each row execute function tl.sync_employee_pins();
create trigger room_employee_pins after update of data on tl.rooms for each row when (old.data->'people' is distinct from new.data->'people') execute function tl.sync_employee_pins();
select tl.seed_employee_pins(room_id) from tl.workspace;

create function tl.off_status(r tl.time_off) returns text language sql stable set search_path='' as $$
 select case when r.state='covering' and not exists(
 select from jsonb_array_elements_text(r.shift_ids) id where not exists(
 select from jsonb_array_elements(coalesce(
 (select requests from tl.weeks where room_id=r.room_id and week_start=date_trunc('week',r.day)::date),
 case when date_trunc('week',r.day)::date=date '2026-12-07' then (select data->'requests' from tl.rooms where id=r.room_id) else '[]'::jsonb end
 )) q where q->>'id'=id and q->>'state'='accepted'
 )) then 'approved' else r.state end
$$;
create function tl.leave_list(rid uuid,pid text default null) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'person',r.person_id,'day',r.day,'reason',r.reason,'state',tl.off_status(r),'created_at',r.created_at) order by r.day),'[]'::jsonb)
 from tl.time_off r where r.room_id=rid and (pid is null or person_id=pid)
$$;
create or replace function tl.week_state(rid uuid,s jsonb,w date) returns jsonb language sql stable set search_path='' as $$
 select coalesce(
 (select s||jsonb_build_object('shifts',wk.shifts,'requests',wk.requests) from tl.weeks wk where wk.room_id=rid and wk.week_start=w),
 case when w=date '2026-12-07' then s else s||jsonb_build_object('shifts','[]'::jsonb,'requests','[]'::jsonb) end
 )||jsonb_build_object('time_off',coalesce((select jsonb_agg(jsonb_build_object('p',person_id,'d',day-w)) from tl.time_off where room_id=rid and day>=w and day<w+7 and state in ('covering','approved')),'[]'::jsonb))
$$;

create function public.tl_worker_directory() returns jsonb language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',p->>'id','name',p->>'name') order by p->>'name'),'[]'::jsonb)
 from tl.workspace w join tl.rooms r on r.id=w.room_id cross join lateral jsonb_array_elements(r.data->'people') p
 join tl.employee_pins pin on pin.room_id=r.id and pin.person_id=p->>'id' and pin.active
$$;
create function public.tl_worker_login(person text,pin text) returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid;credential tl.employee_pins;ipkey text;personkey text;n int;v_bucket timestamptz;session_token text;
begin
 select room_id into rid from tl.workspace;
 v_bucket:=to_timestamp(floor(extract(epoch from now())/900)*900);
 ipkey:='ip:'||encode(extensions.digest(coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'x-forwarded-for','unknown'),'sha256'),'hex');
 personkey:='person:'||rid||':'||left(coalesce(person,''),80);
 delete from tl.pin_attempts where tl.pin_attempts.bucket<now()-interval '1 day';
 insert into tl.pin_attempts values(ipkey,v_bucket,1) on conflict(key) do update set attempts=case when tl.pin_attempts.bucket=excluded.bucket then tl.pin_attempts.attempts+1 else 1 end,bucket=excluded.bucket returning attempts into n;
 if n>60 then return jsonb_build_object('error','Demasiados intentos. Espera 15 minutos.');end if;
 perform pg_advisory_xact_lock(hashtextextended(personkey,0));
 if exists(select from tl.pin_attempts where key=personkey and tl.pin_attempts.bucket=v_bucket and attempts>=8) then return jsonb_build_object('error','Demasiados intentos. Espera 15 minutos.');end if;
 select * into credential from tl.employee_pins where room_id=rid and person_id=person and active;
 if pin is null or pin !~ '^[0-9]{6}$' or credential.pin_hash is null or extensions.crypt(pin,credential.pin_hash) is distinct from credential.pin_hash or not exists(select from tl.rooms r cross join lateral jsonb_array_elements(r.data->'people') p where r.id=rid and p->>'id'=person) then
 insert into tl.pin_attempts values(personkey,v_bucket,1) on conflict(key) do update set attempts=case when tl.pin_attempts.bucket=excluded.bucket then tl.pin_attempts.attempts+1 else 1 end,bucket=excluded.bucket;
 return jsonb_build_object('error','Nombre o PIN incorrecto.');
 end if;
 delete from tl.pin_attempts where key=personkey;
 delete from tl.worker_sessions where expires_at<now();
 session_token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into tl.worker_sessions values(extensions.digest(session_token,'sha256'),rid,person,now()+interval '12 hours');
 return jsonb_build_object('token',session_token,'expires_at',now()+interval '12 hours');
end $$;

create function public.tl_worker_access(session_token text,op text default 'read',args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare credential tl.worker_sessions;person jsonb;s jsonb;k jsonb;rid uuid;w date;requested date;req tl.time_off;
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
 if requested is null or requested<timezone('America/Guayaquil',now())::date or requested>timezone('America/Guayaquil',now())::date+365 or length(coalesce(args->>'reason',''))>300 then raise exception 'Revisa la fecha y el motivo del permiso.';end if;
 insert into tl.time_off(room_id,person_id,day,reason) values(rid,credential.person_id,requested,coalesce(args->>'reason',''))
 on conflict(room_id,person_id,day) do update set state='pending',reason=excluded.reason,shift_ids='[]',created_at=now()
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

create function tl.decide_leave(request_id uuid,decision text) returns void language plpgsql set search_path='' as $$
declare r tl.time_off;s jsonb;roomkey uuid;w date;t jsonb;ids jsonb:='[]';requests jsonb;
begin
 select r1.* into r from tl.time_off r1 join tl.workspace ws on ws.room_id=r1.room_id where r1.id=request_id;
 if r.id is null then raise exception 'Solicitud no encontrada';end if;
 -- Keep the same room-first lock order as employee submissions and schedule edits.
 select data,(keys->>'admin')::uuid into s,roomkey from tl.rooms where id=r.room_id for update;
 select * into r from tl.time_off where id=request_id for update;
 if r.state<>'pending' then raise exception 'La solicitud ya fue atendida. Actualiza Coberturas.';end if;
 if decision='deny' then update tl.time_off set state='denied' where id=r.id;return;end if;
 if decision<>'approve' then raise exception 'Decisión inválida';end if;
 w:=date_trunc('week',r.day)::date;s:=tl.week_state(r.room_id,s,w);requests:=s->'requests';
 for t in select value from jsonb_array_elements(s->'shifts') where value->>'p'=r.person_id and (value->>'d')::int=r.day-w loop
 ids:=ids||jsonb_build_array(t->>'id');
 if not exists(select from jsonb_array_elements(requests) q where q->>'id'=t->>'id' and q->>'state' in ('open','offered')) then
 select coalesce(jsonb_agg(q),'[]') into requests from jsonb_array_elements(requests) q where q->>'id'<>t->>'id';
 requests:=requests||jsonb_build_array(jsonb_build_object('id',t->>'id','owner',r.person_id,'state','open','to','','declined','[]'::jsonb));
 end if;
 end loop;
 s:=jsonb_set(s,'{requests}',requests);perform tl.save_week(r.room_id,w,s);
 update tl.time_off set state=case when jsonb_array_length(ids)=0 then 'approved' else 'covering' end,shift_ids=ids where id=r.id;
end $$;
revoke all on function public.tl_worker_directory(),public.tl_worker_login(text,text),public.tl_worker_access(text,text,jsonb) from public;
grant execute on function public.tl_worker_directory(),public.tl_worker_login(text,text),public.tl_worker_access(text,text,jsonb) to anon,authenticated;
