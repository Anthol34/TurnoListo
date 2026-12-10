create schema if not exists tl;
revoke all on schema tl from public,anon,authenticated;
create table tl.rooms(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), keys jsonb not null, data jsonb not null);
create index on tl.rooms(created_at);
alter table tl.rooms enable row level security;

create function tl.view_state(s jsonb, k jsonb, actor text) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('role',actor,'state',case when actor='admin' then s else s || jsonb_build_object('classes',coalesce((select jsonb_agg(c) from jsonb_array_elements(s->'classes') c where c->>'p'=actor),'[]'::jsonb),'requests',coalesce((select jsonb_agg(x) from jsonb_array_elements(s->'requests') x where actor in (x->>'to',x->>'owner')),'[]'::jsonb)) end,'links',case when actor='admin' then k-'admin' else '{}'::jsonb end);
$$;
create function public.tl_new() returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb:='{"people":[{"id":"so","name":"Sofía Ruiz","contract":"PT","skills":["Cajeros","Apoyo"]},{"id":"le","name":"Leo Mora","contract":"PT","skills":["Cajeros","Barreros"]},{"id":"in","name":"Inés Vera","contract":"PT","skills":["Cajeros","Heladores"]},{"id":"da","name":"Dani Paz","contract":"PT","skills":["Cajeros","Apoyo"]},{"id":"ma","name":"Mar Torres","contract":"FT","skills":["Cocina","Apoyo"]},{"id":"jo","name":"Joel Gil","contract":"FT","skills":["Barreros","Cocina","Heladores"]}],"rules":{"PT":{"minH":20,"maxH":20,"minD":3,"maxD":5,"lengths":[4,5,8]},"FT":{"minH":40,"maxH":40,"minD":5,"maxD":5,"lengths":[8]}},"classes":[{"p":"da","d":4,"a":10,"b":15},{"p":"le","d":1,"a":8,"b":12},{"p":"in","d":2,"a":8,"b":12}],"shifts":[{"id":"so0","p":"so","d":0,"a":12,"b":16,"sec":"Cajeros"},{"id":"so1","p":"so","d":1,"a":12,"b":16,"sec":"Cajeros"},{"id":"so2","p":"so","d":2,"a":12,"b":16,"sec":"Cajeros"},{"id":"so3","p":"so","d":3,"a":12,"b":16,"sec":"Cajeros"},{"id":"so4","p":"so","d":4,"a":12,"b":16,"sec":"Cajeros"},{"id":"le0","p":"le","d":0,"a":12,"b":16,"sec":"Barreros"},{"id":"le2","p":"le","d":2,"a":12,"b":16,"sec":"Barreros"},{"id":"le3","p":"le","d":3,"a":12,"b":16,"sec":"Barreros"},{"id":"le5","p":"le","d":5,"a":12,"b":16,"sec":"Barreros"},{"id":"in0","p":"in","d":0,"a":14,"b":18,"sec":"Heladores"},{"id":"in1","p":"in","d":1,"a":14,"b":18,"sec":"Heladores"},{"id":"in3","p":"in","d":3,"a":14,"b":18,"sec":"Heladores"},{"id":"in6","p":"in","d":6,"a":14,"b":18,"sec":"Heladores"},{"id":"da0","p":"da","d":0,"a":16,"b":20,"sec":"Apoyo"},{"id":"da1","p":"da","d":1,"a":16,"b":20,"sec":"Apoyo"},{"id":"da2","p":"da","d":2,"a":16,"b":20,"sec":"Apoyo"},{"id":"da3","p":"da","d":3,"a":16,"b":20,"sec":"Apoyo"},{"id":"ma0","p":"ma","d":0,"a":8,"b":16,"sec":"Cocina"},{"id":"ma1","p":"ma","d":1,"a":8,"b":16,"sec":"Cocina"},{"id":"ma2","p":"ma","d":2,"a":8,"b":16,"sec":"Cocina"},{"id":"ma3","p":"ma","d":3,"a":8,"b":16,"sec":"Cocina"},{"id":"ma4","p":"ma","d":4,"a":8,"b":16,"sec":"Cocina"},{"id":"jo1","p":"jo","d":1,"a":10,"b":18,"sec":"Barreros"},{"id":"jo2","p":"jo","d":2,"a":10,"b":18,"sec":"Barreros"},{"id":"jo3","p":"jo","d":3,"a":10,"b":18,"sec":"Barreros"},{"id":"jo4","p":"jo","d":4,"a":10,"b":18,"sec":"Barreros"},{"id":"jo5","p":"jo","d":5,"a":10,"b":18,"sec":"Barreros"}],"requests":[{"id":"so4","owner":"so","state":"open","to":"","declined":[]}]}'; k jsonb; rid uuid;
begin
 perform pg_advisory_xact_lock(7301862);
 delete from tl.rooms where created_at < now()-interval '7 days';
 if (select count(*) from tl.rooms)>=2000 then raise exception 'La demo está llena'; end if;
 select jsonb_object_agg(p->>'id',gen_random_uuid()) into k from jsonb_array_elements(s->'people') p;
 k:=k||jsonb_build_object('admin',gen_random_uuid());
 insert into tl.rooms(keys,data) values(k,s) returning id into rid;
 return tl.view_state(s,k,'admin')||jsonb_build_object('room',rid,'key',k->>'admin');
end $$;

create function tl.fits(s jsonb,pid text,t jsonb) returns boolean language sql stable set search_path='' as $$
 with person as (select p from jsonb_array_elements(s->'people') p where p->>'id'=pid),
 rules as (select s->'rules'->(p->>'contract') r,p from person),
 assigned as (select x from jsonb_array_elements(s->'shifts') x where x->>'p'=pid and x->>'id'<>t->>'id'),
 blocks as (select x from assigned union all select c from jsonb_array_elements(s->'classes') c where c->>'p'=pid
 union all select y from jsonb_array_elements(s->'requests') req join lateral jsonb_array_elements(s->'shifts') y on y->>'id'=req->>'id' where req->>'owner'=pid and req->>'state'='accepted'),
 week as (select x from assigned union all select t),
 totals as (select sum((x->>'b')::numeric-(x->>'a')::numeric) h,count(distinct x->>'d') d from week)
 select coalesce((select (p->'skills') ? (t->>'sec') and not exists(select from blocks where x->>'d'=t->>'d' and (x->>'a')::numeric<(t->>'b')::numeric and (t->>'a')::numeric<(x->>'b')::numeric)
 and h<=(r->>'maxH')::int and d<=(r->>'maxD')::int
 and (r->'lengths') @> jsonb_build_array((t->>'b')::numeric-(t->>'a')::numeric)
 from rules,totals),false)
$$;

create function public.tl_action(room uuid, token uuid, op text default 'read', args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; k jsonb; actor text; t jsonb; req jsonb; ix int; sx int; target text:=args->>'person'; c jsonb; rr jsonb; candidates jsonb;
begin
 if op='read' then select data,keys into s,k from tl.rooms where id=room;
 else select data,keys into s,k from tl.rooms where id=room for update; end if;
 select key into actor from jsonb_each_text(k) where value=token::text;
 if actor is null then raise exception 'Enlace inválido o caducado'; end if;
 select x,n-1 into t,sx from jsonb_array_elements(s->'shifts') with ordinality z(x,n) where x->>'id'=args->>'shift';
 select x,n-1 into req,ix from jsonb_array_elements(s->'requests') with ordinality z(x,n) where x->>'id'=args->>'shift';
 if op='leave' and actor=t->>'p' and req is null then
 s:=jsonb_set(s,'{requests}',s->'requests'||jsonb_build_array(jsonb_build_object('id',t->>'id','owner',actor,'state','open','to','','declined','[]'::jsonb)));
 elsif op='offer' and actor='admin' and req->>'state' in ('open','offered') and target<>t->>'p' and not ((req->'declined') ? target) and tl.fits(s,target,t) then
 s:=jsonb_set(s,array['requests',ix::text],req||jsonb_build_object('state','offered','to',target));
 elsif op='deny' and actor='admin' and req->>'state' in ('open','offered') then
 s:=jsonb_set(s,array['requests',ix::text],req||jsonb_build_object('state','denied','to',''));
 elsif op in ('accept','decline') and req->>'to'=actor and req->>'state'='offered' then
 if op='accept' then
 if not tl.fits(s,actor,t) then raise exception 'Tu disponibilidad cambió. Rechaza la oferta para pedir otra cobertura.'; end if;
 s:=jsonb_set(s,array['shifts',sx::text,'p'],to_jsonb(actor));
 req:=req||jsonb_build_object('state','accepted');
 else req:=req||jsonb_build_object('state','open','to','','declined',req->'declined'||to_jsonb(actor));end if;
 s:=jsonb_set(s,array['requests',ix::text],req);
 elsif op='classes' and actor<>'admin' and jsonb_typeof(args->'blocks')='array' and jsonb_array_length(args->'blocks')<=100 then
 for c in select value from jsonb_array_elements(args->'blocks') loop
 if not (c ?& array['d','a','b']) or not coalesce((c->>'d')::int between 0 and 6 and (c->>'a')::numeric>=0 and (c->>'b')::numeric<=24 and (c->>'a')::numeric<(c->>'b')::numeric,false) then raise exception 'Horario de clase inválido'; end if;
 end loop;
 select coalesce(jsonb_agg(z),'[]') into c from (select x z from jsonb_array_elements(s->'classes') x where x->>'p'<>actor union all select jsonb_build_object('p',actor,'d',(x->>'d')::int,'a',(x->>'a')::numeric,'b',(x->>'b')::numeric) from jsonb_array_elements(args->'blocks') x) allrows;
 s:=jsonb_set(s,'{classes}',c);
 elsif op='rule' and actor='admin' and args->>'contract' in ('PT','FT') then
 rr:=args->'rule';
 if not coalesce((rr->>'minH')::int between 0 and (rr->>'maxH')::int and (rr->>'maxH')::int between 1 and 80 and (rr->>'minD')::int between 1 and (rr->>'maxD')::int and (rr->>'maxD')::int<=7 and jsonb_array_length(rr->'lengths') between 1 and 12,false) or exists(select from jsonb_array_elements_text(rr->'lengths') v where v::int not between 1 and 12) then raise exception 'Revisa los límites del contrato';end if;
 s:=jsonb_set(s,array['rules',args->>'contract'],rr);
 elsif op='assign' and actor='admin' then
 t:=jsonb_build_object('id',gen_random_uuid(),'sec',args->>'section','a',(args->>'a')::numeric,'b',(args->>'b')::numeric,'d',(args->>'d')::int,'p',target);
 if not coalesce((t->>'d')::int between 0 and 6 and (t->>'a')::numeric>=0 and (t->>'b')::numeric<=24 and tl.fits(s,target,t),false) or jsonb_array_length(s->'shifts')>=150 then raise exception 'El turno no cabe en la disponibilidad o contrato';end if;
 s:=jsonb_set(s,'{shifts}',s->'shifts'||jsonb_build_array(t));
 elsif op<>'read' or op is null then raise exception 'Acción no disponible para este rol o estado'; end if;
 if op<>'read' then update tl.rooms set data=s where id=room;end if;
 return tl.view_state(s,k,actor);
end $$;
revoke all on function public.tl_new(),public.tl_action(uuid,uuid,text,jsonb) from public;
grant execute on function public.tl_new(),public.tl_action(uuid,uuid,text,jsonb) to anon,authenticated;

