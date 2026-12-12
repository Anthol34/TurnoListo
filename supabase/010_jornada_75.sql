-- Agrega la regla de jornada 75% ('75') en tl_action, tl_manage y salas existentes.
create or replace function public.tl_action(room uuid, token uuid, op text default 'read', args jsonb default '{}', week_start date default '2026-12-07') returns jsonb language plpgsql security definer set search_path='' as $$
declare base_s jsonb; s jsonb; k jsonb; actor text; t jsonb; req jsonb; ix int; sx int; target text:=args->>'person'; c jsonb; rr jsonb; src_s jsonb; class_owner text;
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
 elsif op='assign' and actor='admin' then
  t:=jsonb_build_object('id',gen_random_uuid(),'sec',args->>'section','a',(args->>'a')::numeric,'b',(args->>'b')::numeric,'d',(args->>'d')::int,'p',target);
  if not coalesce((t->>'d')::int between 0 and 6 and (t->>'a')::numeric>=0 and (t->>'b')::numeric<=24 and tl.fits(s,target,t),false) or jsonb_array_length(s->'shifts')>=150 then raise exception 'El turno no cabe en la disponibilidad o contrato';end if;
  s:=jsonb_set(s,'{shifts}',s->'shifts'||jsonb_build_array(t));
  perform tl.save_week(room,week_start,s);
 elsif op='edit_shift' and actor='admin' and t is not null then
  t:=t||jsonb_build_object('sec',coalesce(args->>'section',t->>'sec'),'a',(args->>'a')::numeric,'b',(args->>'b')::numeric,'d',coalesce((args->>'d')::int,(t->>'d')::int));
  if not coalesce((t->>'d')::int between 0 and 6 and (t->>'a')::numeric>=0 and (t->>'b')::numeric<=24 and tl.fits(s,t->>'p',t),false) then raise exception 'El turno editado no cabe en la disponibilidad o contrato';end if;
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

create or replace function public.tl_manage(room uuid,token uuid,op text,args jsonb,week_start date default '2026-12-07') returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb;k jsonb;rec jsonb;idx int;pid text:=args->>'id'; nm text:=trim(args->>'name'); sec jsonb; col text;
begin
 select data,keys into s,k from tl.rooms where id=room for update;
 if token is null or k is null or token::text is distinct from k->>'admin' then raise exception 'Se requiere acceso de encargado';end if;
 sec:=coalesce(s->'sections','[{"name":"Cajeros","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Barreros","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Cocina","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Apoyo","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Heladores","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Anfitriones","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]}]'::jsonb);
 if op='section' then
  if not coalesce(nm ~ '^[[:alnum:] ÁÉÍÓÚáéíóúÑñÜü_-]{1,32}$' and (args->>'min')::int between 1 and 50 and (args->>'a')::numeric>=0 and (args->>'b')::numeric<=24 and (args->>'a')::numeric<(args->>'b')::numeric and jsonb_array_length(args->'days') between 1 and 7,false) or exists(select from jsonb_array_elements_text(args->'days') v where v::int not between 0 and 6) then raise exception 'Configuración de sección inválida';end if;
  select n-1 into idx from jsonb_array_elements(sec) with ordinality z(x,n) where lower(x->>'name')=lower(nm);
  if idx is null and jsonb_array_length(sec)>=24 then raise exception 'Máximo 24 secciones';end if;
  col:=case when coalesce(args->>'color','') ~ '^#[0-9a-fA-F]{6}$' then lower(args->>'color') else coalesce(sec->idx->>'color','') end;
  rec:=jsonb_build_object('name',coalesce(sec->idx->>'name',nm),'min',(args->>'min')::int,'a',(args->>'a')::numeric,'b',(args->>'b')::numeric,'days',args->'days');
  if col<>'' then rec:=rec||jsonb_build_object('color',col); end if;
  sec:=case when idx is null then sec||jsonb_build_array(rec) else jsonb_set(sec,array[idx::text],rec) end;
 elsif op='employee' then
  if not coalesce(length(nm) between 1 and 50 and args->>'contract' in ('PT','75','FT') and jsonb_array_length(args->'skills') between 1 and 24,false) or exists(select from jsonb_array_elements_text(args->'skills') skill where not exists(select from jsonb_array_elements(sec) x where x->>'name'=skill)) then raise exception 'Revisa nombre, contrato y secciones';end if;
  if pid='' then
   if jsonb_array_length(s->'people')>=80 then raise exception 'Máximo 80 empleados';end if;
   pid:=gen_random_uuid()::text;k:=k||jsonb_build_object(pid,gen_random_uuid());
  else select n-1 into idx from jsonb_array_elements(s->'people') with ordinality z(x,n) where x->>'id'=pid;
  if idx is null then raise exception 'Empleado inexistente';end if;end if;
  rec:=jsonb_build_object('id',pid,'name',nm,'contract',args->>'contract','skills',args->'skills');
  if idx is null then s:=jsonb_set(s,'{people}',s->'people'||jsonb_build_array(rec));else s:=jsonb_set(s,array['people',idx::text],rec);end if;
 else raise exception 'Operación inválida';end if;
 s:=jsonb_set(s,'{sections}',sec);update tl.rooms set data=s,keys=k where id=room;
 return tl.view_state(tl.week_state(room,s,week_start),k,'admin');
end $$;

update tl.rooms
set data = jsonb_set(
 case
  when (data->'rules') ? '75' then data
  else jsonb_set(data, '{rules,75}', '{"minH":30,"maxH":30,"minD":4,"maxD":5,"lengths":[4,5,6,8]}'::jsonb)
 end,
 '{people}',
 coalesce((
  select jsonb_agg(
   case when p->>'id'='karen' and p->>'contract'='PT' then p||'{"contract":"75"}'::jsonb else p end
  ) from jsonb_array_elements(data->'people') p
 ), data->'people')
);
notify pgrst, 'reload schema';
