-- Match the owner's display defaults; List mode remains an individual preference.
alter table public.planner_vm_settings alter column day_time_markers set default true;
update public.planner_vm_settings set week_scale_to_duration=false,month_scale_to_duration=false,day_time_markers=true;
