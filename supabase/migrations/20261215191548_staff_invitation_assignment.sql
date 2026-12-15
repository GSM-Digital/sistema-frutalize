alter table public.staff_members
  add column department text check (length(trim(department)) between 1 and 80),
  add column job_title text check (length(trim(job_title)) between 1 and 80);

grant select (department, job_title) on public.staff_members to authenticated;

-- Save the assignment in the same transaction as the invitation's role.
-- Legacy invitations and profile edits can omit both fields.
do $$
declare
  v_command text := pg_get_functiondef('private.operations_command(uuid,text,text,jsonb)'::regprocedure);
  v_save text := 'on conflict(user_id) do update set display_name = excluded.display_name,role = excluded.role;';
  v_audit text := $anchor$select jsonb_build_object('user_id',user_id,'display_name',display_name,'role',role,'active',active) into v_after from public.staff_members where user_id=v_id;$anchor$;
begin
  if strpos(v_command, v_save) = 0 or strpos(v_command, v_audit) = 0 then
    raise exception 'A função de equipe não corresponde à versão esperada.';
  end if;

  v_command := replace(v_command, v_save, v_save || $change$
      if v_data ?| array['department', 'job_title'] then
        update public.staff_members
        set department = private.operations_text(v_data, 'department', 1, 80),
            job_title = private.operations_text(v_data, 'job_title', 1, 80)
        where user_id = v_id;
        if v_before is not null then
          v_before := v_before || jsonb_build_object(
            'department', v_staff.department, 'job_title', v_staff.job_title
          );
        end if;
      end if;$change$);

  execute replace(v_command, v_audit, v_audit || $change$
    if p_action = 'save' and v_data ?| array['department', 'job_title'] then
      select v_after || jsonb_build_object('department', department, 'job_title', job_title)
        into v_after from public.staff_members where user_id = v_id;
    end if;$change$);
end;
$$;
