-- Legacy capability endpoints are internal now. All browser access uses Supabase Auth.
revoke execute on function public.tl_new() from public,anon,authenticated;
revoke execute on function public.tl_action(uuid,uuid,text,jsonb,date) from public,anon,authenticated;
revoke execute on function public.tl_manage(uuid,uuid,text,jsonb,date) from public,anon,authenticated;
revoke execute on function public.tl_apply_plan(uuid,uuid,jsonb,jsonb,date) from public,anon,authenticated;
revoke execute on function public.tl_class_image(uuid,uuid,text,text,text) from public,anon,authenticated;
revoke execute on function public.tl_next_week(uuid,uuid) from public,anon,authenticated;
