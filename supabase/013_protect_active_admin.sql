create function tl.protect_admin() returns trigger language plpgsql set search_path='' as $$
begin
 if old.role='admin' and old.active and (not new.active or new.role<>'admin') then
 perform pg_advisory_xact_lock(7301990);
 if not exists(select from public.tl_accounts where id<>old.id and role='admin' and active) then raise exception 'Debe quedar un administrador activo';end if;
 end if;return new;
end $$;
create trigger protect_active_admin before update on public.tl_accounts for each row execute function tl.protect_admin();