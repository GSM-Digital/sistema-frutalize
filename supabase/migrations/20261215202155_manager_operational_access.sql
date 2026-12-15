-- Operational access and administration of identities are independent.
create function private.is_staff_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.operations_role() is not distinct from 'admin';
$$;
revoke all on function private.is_staff_admin() from public, anon, authenticated;
grant execute on function private.is_staff_admin() to authenticated;

alter policy agent_sessions_admin_read on public.agent_sessions
  using ((select private.is_staff_admin()));
alter policy agent_messages_admin_read on public.agent_messages
  using ((select private.is_staff_admin()));
alter policy agent_staff_admin_read on public.staff_members
  using ((select private.is_staff_admin()));
alter policy support_admin_read on public.support_reports
  using ((select private.is_staff_admin()));
alter policy support_admin_update on public.support_reports
  using ((select private.is_staff_admin())) with check ((select private.is_staff_admin()));
alter policy inventory_admin_read on public.audit_events
  using ((select private.is_staff_admin()) or (
    (select public.can_manage_inventory()) and entity not in ('staff_members', 'operations_staff')
  ));

do $$
begin
  if to_regclass('storage.objects') is not null then
    execute $policy$alter policy support_images_read on storage.objects
      using (bucket_id='frutalize-support'
        and ((select private.is_staff_admin()) or private.support_staged_image(name)))$policy$;
  end if;
end;
$$;

-- Preserve the admin gate of the existing account RPCs before widening inventory.
do $$
declare
  fn regprocedure;
  definition text;
  old_guard constant text := 'public.can_manage_inventory()';
begin
  foreach fn in array array[
    'public.admin_staff_directory()'::regprocedure,
    'public.admin_set_production_pin(uuid,text)'::regprocedure,
    'public.admin_record_auth_change(uuid,text)'::regprocedure
  ] loop
    definition := pg_get_functiondef(fn);
    if strpos(definition, old_guard) = 0 then
      raise exception 'Validação administrativa esperada em %.', fn;
    end if;
    execute replace(definition, old_guard, 'private.is_staff_admin()');
  end loop;
end;
$$;

create or replace function public.can_manage_inventory() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.staff_members
    where user_id = (select auth.uid()) and active and role in ('admin', 'manager')
  );
$$;

create or replace function private.receipt_object_allowed(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  staff_role text := private.operations_role();
begin
  if staff_role is null or staff_role not in ('admin', 'manager')
    or array_length(parts, 1) is distinct from 3 or parts[2] <> auth.uid()::text
    or parts[1] !~ '^[a-f0-9-]{36}$'
    or parts[3] !~ '^[a-f0-9-]{36}\.(pdf|png|jpg|jpeg)$' then return false; end if;
  return exists(select 1 from public.receipts where id = parts[1]::uuid);
exception when invalid_text_representation then return false;
end;
$$;

-- The existing commands retain validation, locks, idempotency and audit output.
do $$
declare
  command_definition text := replace(pg_get_functiondef('private.operations_command(uuid,text,text,jsonb)'::regprocedure), chr(13), '');
  snapshot_definition text := replace(pg_get_functiondef('private.operations_snapshot(text)'::regprocedure), chr(13), '');
  command_modules constant text := $old$(p_module in ('inventory','receiving','finance','commercial') and v_role <> 'admin')
    or (p_module in ('staff','alerts') and v_role not in ('admin','manager'))$old$;
  snapshot_modules constant text := $old$(p_module in ('inventory','receiving','finance','commercial') and v_role<>'admin')
    or (p_module in ('staff','alerts') and v_role not in ('admin','manager'))$old$;
  staff_member_fields constant text := $old$'role',role,'active',active,'created_at',created_at) order by display_name)$old$;
  staff_guard constant text := $old$if v_role = 'manager' and (v_data->>'role' not in ('manager','collaborator') or v_staff.user_id is not null)
        then raise exception 'Gestor só cadastra novos gestores e colaboradores.' using errcode = '42501'; end if;$old$;
  staff_lock constant text := $old$perform pg_advisory_xact_lock(hashtextextended('staff-permissions',0));
    v_id := (v_data->>'user_id')::uuid;$old$;
  staff_block constant text := $old$elsif p_action in ('block','reactivate') then$old$;
  staff_audit constant text := $old$if p_action = 'save' and v_data ?| array['department', 'job_title'] then$old$;
begin
  if strpos(command_definition, command_modules) = 0
    or strpos(snapshot_definition, snapshot_modules) = 0
    or strpos(snapshot_definition, staff_member_fields) = 0
    or strpos(command_definition, staff_guard) = 0
    or strpos(command_definition, staff_lock) = 0
    or strpos(command_definition, staff_block) = 0
    or strpos(command_definition, staff_audit) = 0
  then raise exception 'Versão inesperada das operações. Confira as migrações de equipe.'; end if;

  command_definition := replace(command_definition, command_modules,
    $new$p_module <> 'time' and v_role not in ('admin','manager')$new$);
  snapshot_definition := replace(snapshot_definition, snapshot_modules,
    $new$p_module <> 'time' and v_role not in ('admin','manager')$new$);
  snapshot_definition := replace(snapshot_definition, staff_member_fields, $new$
      'role',role,'active',active,'created_at',created_at,
      'department',case when v_role = 'admin' or role = 'collaborator' then department end,
      'job_title',case when v_role = 'admin' or role = 'collaborator' then job_title end) order by display_name)$new$);
  command_definition := replace(command_definition, staff_lock, $new$
    perform pg_advisory_xact_lock(hashtextextended('staff-permissions',0));
    v_role := private.operations_role();
    if v_role is null or v_role not in ('admin','manager') then
      raise exception 'Acesso não autorizado.' using errcode = '42501';
    end if;
    v_id := (v_data->>'user_id')::uuid;$new$);
  command_definition := replace(command_definition, staff_guard, $new$
      if v_role = 'manager' and not (
        (v_id = v_actor and v_data->>'role' is not distinct from 'manager'
          and not (v_data ?| array['department', 'job_title']))
        or (v_staff.user_id is null and v_data->>'role' is not distinct from 'collaborator')
      ) then
        raise exception 'Gestor só vincula colaboradores e pode atualizar o próprio nome.' using errcode = '42501';
      end if;$new$);
  command_definition := replace(command_definition, staff_block, $new$
    elsif p_action = 'edit_collaborator' then
      if v_staff.role is distinct from 'collaborator' or v_data ? 'role' then
        raise exception 'Esta edição é exclusiva para cadastros de colaboradores.' using errcode = '42501';
      end if;
      v_before := v_before || jsonb_build_object('department', v_staff.department, 'job_title', v_staff.job_title);
      update public.staff_members set
        display_name = private.operations_text(v_data, 'display_name', 2, 120),
        department = case when v_data ? 'department' then private.operations_text(v_data, 'department', 1, 80) else department end,
        job_title = case when v_data ? 'job_title' then private.operations_text(v_data, 'job_title', 1, 80) else job_title end
      where user_id = v_id;
    elsif p_action in ('block','reactivate') then$new$);
  command_definition := replace(command_definition, staff_audit,
    $new$if p_action = 'edit_collaborator' or (p_action = 'save' and v_data ?| array['department', 'job_title']) then$new$);

  execute command_definition;
  execute snapshot_definition;
end;
$$;
