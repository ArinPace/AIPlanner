-- Include saved icon color in cached metadata without fetching note bodies.
create or replace function public.planner_files_metadata_compute(p_username text) returns jsonb
language plpgsql stable set search_path='' as $$
declare w public.planner_files; items jsonb; item jsonb; summaries jsonb='[]'; i integer;
begin
 select * into w from public.planner_files where username=p_username;
 if not found then return null; end if;
 items=coalesce(w.state->'files','[]'::jsonb);
 for i in 0..jsonb_array_length(items)-1 loop
  item=items->i;
  summaries=summaries||jsonb_build_array(jsonb_build_object('id',item->'id','folderId',item->'folderId','name',item->'name','format',coalesce(item->>'format','text'),'pinned',coalesce((item->>'pinned')::boolean,false),'tags',coalesce(item->'tags','[]'::jsonb),'updatedAt',item->'updatedAt')||case when item ? 'systemRole' then jsonb_build_object('systemRole',item->'systemRole') else '{}'::jsonb end||case when item ? 'color' then jsonb_build_object('color',item->'color') else '{}'::jsonb end);
 end loop;
 return jsonb_build_object('revision',w.revision,'folders',coalesce(w.state->'folders','[]'::jsonb),'files',summaries,'documents',coalesce(w.state->'documents','[]'::jsonb));
end $$;
revoke all on function public.planner_files_metadata_compute(text) from public,anon,authenticated;
grant execute on function public.planner_files_metadata_compute(text) to service_role;
delete from public.planner_files_read_cache where kind='metadata';
