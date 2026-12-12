-- Permite al encargado gestionar y escanear imágenes de horarios de clases por empleado.
drop function if exists public.tl_class_image(uuid, uuid, text, text);
create or replace function public.tl_class_image(room uuid, token uuid, op text, payload text default null, person text default null)
returns text language plpgsql security definer set search_path='' as $$
declare actor text; target text; bytes bytea; pdata jsonb;
begin
 select k.key, r.data into actor, pdata from tl.rooms r cross join lateral jsonb_each_text(r.keys) k
 where r.id=room and k.value=token::text;
 if actor is null then raise exception 'Enlace inválido o caducado';end if;
 target:=case when actor='admin' then coalesce(nullif(person,''),'') else actor end;
 if target='' or not exists(select 1 from jsonb_array_elements(pdata->'people') p where p->>'id'=target) then
  raise exception 'Selecciona un empleado válido';
 end if;
 if op='read' then
  return (select replace(encode(image,'base64'),chr(10),'') from tl.class_images where room_id=room and person_id=target);
 elsif op='remove' then
  delete from tl.class_images where room_id=room and person_id=target;
 elsif op='save' then
  if payload is null or length(payload)>400000 then raise exception 'Imagen demasiado grande';end if;
  bytes:=decode(payload,'base64');
  if substring(bytes from 1 for 3)<>decode('ffd8ff','hex') then raise exception 'Se requiere una imagen JPEG';end if;
  perform pg_advisory_xact_lock(7301863);
  if pg_total_relation_size('tl.class_images')>128000000 then raise exception 'Sin espacio para nuevas imágenes';end if;
  insert into tl.class_images values(room,target,bytes) on conflict(room_id,person_id) do update set image=excluded.image;
 else raise exception 'Acción desconocida';end if;
 return 'ok';
end $$;
revoke all on function public.tl_class_image(uuid,uuid,text,text,text) from public;
grant execute on function public.tl_class_image(uuid,uuid,text,text,text) to anon,authenticated;
notify pgrst, 'reload schema';
