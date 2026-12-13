create table public.tl_accounts(
 id uuid primary key references auth.users(id) on delete cascade,
 username text not null unique check(username ~ '^[a-z0-9_]{3,24}$'),
 role text not null default 'manager' check(role in ('admin','manager')),
 active boolean not null default true,
 created_at timestamptz not null default now()
);
alter table public.tl_accounts enable row level security;
create policy own_account on public.tl_accounts for select to authenticated using (id=(select auth.uid()));
revoke all on public.tl_accounts from anon,authenticated;
grant select on public.tl_accounts to authenticated;
grant all on public.tl_accounts to service_role;
create table tl.workspace(singleton boolean primary key default true check(singleton),room_id uuid not null references tl.rooms(id));
alter table tl.workspace enable row level security;
do $$ declare created jsonb;begin
 created:=public.tl_new();
 insert into tl.workspace(room_id) values((created->>'room')::uuid);
end $$;
create function public.tl_access(op text default 'read', args jsonb default '{}', week_start date default '2026-12-07')
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.tl_accounts;rid uuid;secret uuid;result jsonb;
begin
 select * into account from public.tl_accounts where id=auth.uid() and active;
 if account.id is null then raise exception 'Cuenta sin acceso o desactivada';end if;
 if op='account' then return jsonb_build_object('id',account.id,'username',account.username,'role',account.role);end if;
 select w.room_id,(r.keys->>'admin')::uuid into rid,secret from tl.workspace w join tl.rooms r on r.id=w.room_id;
 if op='adopt_room' and account.role='admin' then
 -- An administrator may recover a previous browser-owned demo using its original capability.
 if not exists(select from tl.rooms where id=(args->>'room')::uuid and keys->>'admin'=args->>'token') then raise exception 'No se pudo recuperar la sala anterior';end if;
 update tl.workspace set room_id=(args->>'room')::uuid;
 return jsonb_build_object('ok',true);
 elsif op='plan' then result:=public.tl_apply_plan(rid,secret,args->'expected',args->'plan',week_start);
 elsif op in ('employee','section') then result:=public.tl_manage(rid,secret,op,args,week_start);
 elsif op='image' then return to_jsonb(public.tl_class_image(rid,secret,args->>'op',args->>'payload',args->>'person'));
 elsif op in ('read','leave','offer','deny','accept','decline','classes','rule','assign','edit_shift','remove_shift','copy_week') then result:=public.tl_action(rid,secret,op,args,week_start);
 else raise exception 'Acción no disponible';end if;
 return result-'links'-'room'-'key';
end $$;
revoke all on function public.tl_access(text,jsonb,date) from public,anon;
grant execute on function public.tl_access(text,jsonb,date) to authenticated;

