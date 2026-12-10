create function public.tl_apply_plan(room uuid,token uuid,expected jsonb,plan jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb;k jsonb;t jsonb;
begin
 select data,keys into s,k from tl.rooms where id=room for update;
 if k is null or token is null or token::text is distinct from k->>'admin' then raise exception 'Se requiere acceso de encargado';end if;
 if s is distinct from expected then raise exception 'La semana ha cambiado. Actualiza y genera otra propuesta.';end if;
 if jsonb_typeof(plan) is distinct from 'array' or jsonb_array_length(plan) not between 1 and 150 or jsonb_array_length(s->'shifts')+jsonb_array_length(plan)>150 then raise exception 'Propuesta inválida';end if;
 for t in select value from jsonb_array_elements(plan) loop
 t:=jsonb_build_object('id',gen_random_uuid(),'sec',t->>'sec','p',t->>'p','d',(t->>'d')::int,'a',(t->>'a')::numeric,'b',(t->>'b')::numeric);
 if not coalesce((t->>'d')::int between 0 and 6 and (t->>'a')::numeric>=0 and (t->>'b')::numeric<=24 and tl.fits(s,t->>'p',t),false) then raise exception 'Hay un turno incompatible. Actualiza la propuesta.';end if;
 s:=jsonb_set(s,'{shifts}',s->'shifts'||jsonb_build_array(t));
 end loop;
 update tl.rooms set data=s where id=room;
 return tl.view_state(s,k,'admin');
end $$;
revoke all on function public.tl_apply_plan(uuid,uuid,jsonb,jsonb) from public;
grant execute on function public.tl_apply_plan(uuid,uuid,jsonb,jsonb) to anon,authenticated;
