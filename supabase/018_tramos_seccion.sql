-- Agrega múltiples tramos horarios (slots) y modo relevo continuo (relay) por sección en tl_manage.
create or replace function public.tl_manage(room uuid,token uuid,op text,args jsonb,week_start date default '2026-12-07') returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb;k jsonb;rec jsonb;idx int;pid text:=args->>'id'; nm text:=trim(args->>'name'); sec jsonb; col text;
 slots jsonb; min_v int; a_v numeric; b_v numeric;
begin
 select data,keys into s,k from tl.rooms where id=room for update;
 if token is null or k is null or token::text is distinct from k->>'admin' then raise exception 'Se requiere acceso de encargado';end if;
 sec:=coalesce(s->'sections','[{"name":"Cajeros","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Barreros","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Cocina","min":2,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Apoyo","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Heladores","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]},{"name":"Anfitriones","min":1,"a":12,"b":16,"days":[0,1,2,3,4,5,6]}]'::jsonb);
 if op='section' then
  if jsonb_typeof(args->'slots')='array' and jsonb_array_length(args->'slots') between 1 and 8 then
   slots:=args->'slots';
  else
   slots:=jsonb_build_array(jsonb_build_object('a',(args->>'a')::numeric,'b',(args->>'b')::numeric,'min',(args->>'min')::int));
  end if;
  if not coalesce(nm ~ '^[[:alnum:] ÁÉÍÓÚáéíóúÑñÜü_-]{1,32}$' and jsonb_array_length(args->'days') between 1 and 7,false)
   or exists(select from jsonb_array_elements_text(args->'days') v where v::int not between 0 and 6)
   or exists(select from jsonb_array_elements(slots) sl where not coalesce((sl->>'min')::int between 1 and 50 and (sl->>'a')::numeric>=0 and (sl->>'b')::numeric<=24 and (sl->>'a')::numeric<(sl->>'b')::numeric,false)) then
   raise exception 'Configuración de sección inválida';
  end if;
  select min((sl->>'a')::numeric), max((sl->>'b')::numeric), max((sl->>'min')::int) into a_v, b_v, min_v from jsonb_array_elements(slots) sl;
  select n-1 into idx from jsonb_array_elements(sec) with ordinality z(x,n) where lower(x->>'name')=lower(nm);
  if idx is null and jsonb_array_length(sec)>=24 then raise exception 'Máximo 24 secciones';end if;
  col:=case when coalesce(args->>'color','') ~ '^#[0-9a-fA-F]{6}$' then lower(args->>'color') else coalesce(sec->idx->>'color','') end;
  rec:=jsonb_build_object('name',coalesce(sec->idx->>'name',nm),'min',min_v,'a',a_v,'b',b_v,'days',args->'days','slots',slots,'relay',coalesce((args->>'relay')::boolean,false));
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
revoke all on function public.tl_manage(uuid,uuid,text,jsonb,date) from public,anon,authenticated;
notify pgrst, 'reload schema';
