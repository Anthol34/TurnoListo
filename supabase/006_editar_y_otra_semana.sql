-- Agrega edición y eliminación de turnos en tl_action y creación de la siguiente semana en tl_next_week.
create or replace function public.tl_action(room uuid, token uuid, op text default 'read', args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; k jsonb; actor text; t jsonb; req jsonb; ix int; sx int; target text:=args->>'person'; c jsonb; rr jsonb;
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
 elsif op='edit_shift' and actor='admin' and t is not null then
  t:=t||jsonb_build_object('sec',coalesce(args->>'section',t->>'sec'),'a',(args->>'a')::numeric,'b',(args->>'b')::numeric,'d',coalesce((args->>'d')::int,(t->>'d')::int));
  if not coalesce((t->>'d')::int between 0 and 6 and (t->>'a')::numeric>=0 and (t->>'b')::numeric<=24 and tl.fits(s,t->>'p',t),false) then raise exception 'El turno editado no cabe en la disponibilidad o contrato';end if;
  s:=jsonb_set(s,array['shifts',sx::text],t);
 elsif op='remove_shift' and actor='admin' and t is not null then
  select coalesce(jsonb_agg(x),'[]'::jsonb) into c from jsonb_array_elements(s->'shifts') x where x->>'id'<>t->>'id';
  s:=jsonb_set(s,'{shifts}',c);
  select coalesce(jsonb_agg(x),'[]'::jsonb) into rr from jsonb_array_elements(s->'requests') x where x->>'id'<>t->>'id';
  s:=jsonb_set(s,'{requests}',rr);
 elsif op<>'read' or op is null then raise exception 'Acción no disponible para este rol o estado'; end if;
 if op<>'read' then update tl.rooms set data=s where id=room;end if;
 return tl.view_state(s,k,actor);
end $$;

create or replace function public.tl_next_week(room uuid, token uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; k jsonb; new_s jsonb; new_k jsonb; rid uuid;
begin
 select data,keys into s,k from tl.rooms where id=room;
 if k is null or token is null or token::text is distinct from k->>'admin' then raise exception 'Se requiere acceso de encargado'; end if;
 if (select count(*) from tl.rooms)>=2000 then raise exception 'Capacidad máxima alcanzada'; end if;
 rid:=gen_random_uuid();
 new_s:=jsonb_build_object(
  'people',coalesce(s->'people','[]'::jsonb),
  'rules',coalesce(s->'rules','{}'::jsonb),
  'sections',coalesce(s->'sections','[]'::jsonb),
  'classes',coalesce(s->'classes','[]'::jsonb),
  'shifts','[]'::jsonb,
  'requests','[]'::jsonb
 );
 select jsonb_object_agg(p->>'id',gen_random_uuid()) into new_k from jsonb_array_elements(new_s->'people') p;
 new_k:=coalesce(new_k,'{}'::jsonb)||jsonb_build_object('admin',gen_random_uuid());
 insert into tl.rooms(id,data,keys) values (rid,new_s,new_k);
 return tl.view_state(new_s,new_k,'admin')||jsonb_build_object('room',rid,'key',new_k->>'admin');
end $$;

revoke all on function public.tl_next_week(uuid,uuid) from public;
grant execute on function public.tl_next_week(uuid,uuid) to anon,authenticated;
notify pgrst, 'reload schema';

