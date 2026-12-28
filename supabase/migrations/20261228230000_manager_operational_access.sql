-- Gestor: o mesmo acesso operacional do colaborador, mais recebimento,
-- despacho e cadastros de itens, produtos, embalagens, fornecedores e clientes.
-- Contas, pagamentos, financeiro, equipe e suporte administrativo continuam
-- restritos ao administrador.

create or replace function public.can_read_inventory()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_members
    where user_id = (select auth.uid())
      and active
      and role in ('admin', 'manager', 'collaborator')
  );
$$;
revoke all on function public.can_read_inventory() from public, anon;
grant execute on function public.can_read_inventory() to authenticated;

create or replace function public.can_receive_merchandise()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_members
    where user_id = (select auth.uid())
      and active
      and role in ('admin', 'manager')
  );
$$;
revoke all on function public.can_receive_merchandise() from public, anon;
grant execute on function public.can_receive_merchandise() to authenticated;

create or replace function public.can_dispatch_merchandise()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_receive_merchandise();
$$;
revoke all on function public.can_dispatch_merchandise() from public, anon;
grant execute on function public.can_dispatch_merchandise() to authenticated;

create or replace function public.can_manage_stock_catalog()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_receive_merchandise();
$$;
revoke all on function public.can_manage_stock_catalog() from public, anon;
grant execute on function public.can_manage_stock_catalog() to authenticated;

create or replace function private.stock_board_actor()
returns text language plpgsql stable set search_path = '' as $$
declare
  v_name text;
begin
  select display_name into v_name from public.staff_members
  where user_id = auth.uid()
    and active
    and role in ('admin', 'manager', 'collaborator')
    and onboarding_completed_at is not null;
  if not found then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  return v_name;
end;
$$;

create or replace function private.can_manage_support() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1
    from public.staff_members
    where user_id = (select auth.uid())
      and active
      and role = 'admin'
  );
$$;

drop policy if exists customers_manager_read on public.customers;
create policy customers_manager_read on public.customers
  for select to authenticated
  using (
    (select public.can_dispatch_merchandise())
    or (select public.can_manage_stock_catalog())
  );

drop policy if exists financial_accounts_operational_read on public.financial_accounts;
create policy financial_accounts_operational_read on public.financial_accounts
  for select to authenticated
  using (
    (select public.can_receive_merchandise())
    or (select public.can_dispatch_merchandise())
  );

drop policy if exists payment_methods_operational_read on public.payment_methods;
create policy payment_methods_operational_read on public.payment_methods
  for select to authenticated
  using (
    (select public.can_receive_merchandise())
    or (select public.can_dispatch_merchandise())
  );

drop policy if exists finance_product_prices_dispatch_read on public.finance_product_prices;
create policy finance_product_prices_dispatch_read on public.finance_product_prices
  for select to authenticated
  using ((select public.can_dispatch_merchandise()));

drop policy if exists receipts_manager_read on public.receipts;
create policy receipts_manager_read on public.receipts
  for select to authenticated
  using ((select public.can_receive_merchandise()));

do $$
declare
  v_sig text;
  v_def text;
begin
  foreach v_sig in array array[
    'private.receive_lot(uuid,jsonb)',
    'private.receive_delivery(uuid,jsonb)',
    'private.receive_delivery_with_photos(uuid,jsonb)',
    'private.receive_delivery_with_photos_many(uuid,jsonb)',
    'private.post_receipt_finance(uuid,uuid,jsonb)',
    'private.receipt_invoice_upload_owned(text)'
  ]
  loop
    v_def := pg_get_functiondef(v_sig::regprocedure);
    if position('can_receive_merchandise' in v_def) = 0 then
      execute replace(
        v_def,
        'public.can_manage_inventory()',
        'public.can_receive_merchandise()'
      );
    end if;
  end loop;

  v_def := pg_get_functiondef(
    'private.dispatch_merchandise(uuid,jsonb,uuid)'::regprocedure
  );
  if position('can_dispatch_merchandise' in v_def) = 0 then
    execute replace(
      v_def,
      'public.can_manage_inventory()',
      'public.can_dispatch_merchandise()'
    );
  end if;

  v_def := pg_get_functiondef(
    'private.save_product_inputs(uuid,jsonb,text)'::regprocedure
  );
  if position('can_manage_stock_catalog' in v_def) = 0 then
    execute replace(
      v_def,
      'public.can_manage_inventory()',
      'public.can_manage_stock_catalog()'
    );
  end if;
end $$;

do $$
declare
  v_def text;
  v_old text := $old$if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_entity is null or p_entity not in ('categories','products','variants','suppliers','customers','locations','financial_accounts','payment_methods') then$old$;
  v_new text := $new$if not public.can_manage_inventory() then
    if not public.can_manage_stock_catalog()
      or p_entity is null
      or p_entity not in ('products','variants','suppliers','customers')
    then
      raise exception 'Acesso não autorizado.' using errcode = '42501';
    end if;
  end if;
  if p_entity is null or p_entity not in ('categories','products','variants','suppliers','customers','locations','financial_accounts','payment_methods') then$new$;
begin
  v_def := pg_get_functiondef(
    'private.save_catalog(text,uuid,jsonb,text)'::regprocedure
  );
  if position('can_manage_stock_catalog' in v_def) = 0 then
    if position(v_old in v_def) = 0 then
      raise exception 'Não foi possível atualizar save_catalog para o gestor.';
    end if;
    execute replace(v_def, v_old, v_new);
  end if;
end $$;

do $$
declare
  v_def text;
  v_old text := $old$if p_tool in ('receive_delivery','move_stock','save_catalog') and not public.can_manage_inventory() then
    raise exception 'Seu acesso não permite esta ação.' using errcode = '42501';
  end if;$old$;
  v_new text := $new$if p_tool = 'receive_delivery' and not public.can_receive_merchandise() then
    raise exception 'Seu acesso não permite esta ação.' using errcode = '42501';
  end if;
  if p_tool = 'save_catalog' and not (
    public.can_manage_inventory()
    or (
      public.can_manage_stock_catalog()
      and coalesce(p_args->>'entity', '') in ('products','variants','suppliers','customers')
    )
  ) then
    raise exception 'Seu acesso não permite esta ação.' using errcode = '42501';
  end if;
  if p_tool = 'move_stock' and not public.can_manage_inventory() then
    raise exception 'Seu acesso não permite esta ação.' using errcode = '42501';
  end if;$new$;
begin
  v_def := pg_get_functiondef(
    'public.agent_propose_action(uuid,text,jsonb,jsonb)'::regprocedure
  );
  if position('can_receive_merchandise' in v_def) = 0 then
    if position(v_old in v_def) = 0 then
      raise exception 'Não foi possível atualizar agent_propose_action para o gestor.';
    end if;
    execute replace(v_def, v_old, v_new);
  end if;
end $$;

do $$
declare
  v_def text;
begin
  v_def := pg_get_functiondef(
    'private.operations_command(uuid,text,text,jsonb)'::regprocedure
  );
  if position($txt$p_module in ('staff','alerts') and v_role <> 'admin'$txt$ in v_def) = 0 then
    v_def := replace(
      v_def,
      $txt$p_module in ('staff','alerts') and v_role not in ('admin','manager')$txt$,
      $txt$p_module in ('staff','alerts') and v_role <> 'admin'$txt$
    );
    execute v_def;
  end if;

  v_def := pg_get_functiondef('private.operations_snapshot(text)'::regprocedure);
  if position($txt$p_module in ('staff','alerts') and v_role <> 'admin'$txt$ in v_def) = 0 then
    v_def := replace(
      v_def,
      $txt$p_module in ('staff','alerts') and v_role not in ('admin','manager')$txt$,
      $txt$p_module in ('staff','alerts') and v_role <> 'admin'$txt$
    );
  end if;
  if position('can_receive_merchandise' in v_def) = 0 then
    v_def := replace(
      v_def,
      $txt$p_module in ('inventory','receiving','finance','commercial') and v_role<>'admin'$txt$,
      $txt$p_module in ('inventory','finance','commercial') and v_role<>'admin'
    or (p_module = 'receiving' and not public.can_receive_merchandise())$txt$
    );
  end if;
  execute v_def;
end $$;

create or replace function public.staff_invite_email_status(p_email text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user_id uuid;
  v_staff record;
  v_customer_name text;
begin
  select role into v_role
  from public.staff_members
  where user_id = (select auth.uid())
    and active;
  if v_role is distinct from 'admin' then
    raise exception 'Seu acesso não permite convidar pessoas.'
      using errcode = '42501';
  end if;

  if v_email = '' or length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(coalesce(to_jsonb(u)->>'email', '')) = v_email
    and coalesce(to_jsonb(u)->>'deleted_at', '') = ''
  limit 1;

  if v_user_id is null then
    return jsonb_build_object('status', 'available');
  end if;

  select m.user_id, m.display_name, m.role, m.active, m.onboarding_completed_at
  into v_staff
  from public.staff_members m
  where m.user_id = v_user_id;

  if found then
    if not v_staff.active then
      return jsonb_build_object(
        'status', 'blocked_staff',
        'display_name', v_staff.display_name
      );
    end if;
    if v_staff.onboarding_completed_at is null then
      return jsonb_build_object(
        'status', 'pending_invite',
        'display_name', v_staff.display_name
      );
    end if;
    return jsonb_build_object(
      'status', 'active_staff',
      'display_name', v_staff.display_name,
      'role', v_staff.role
    );
  end if;

  select nullif(trim(c.name), '') into v_customer_name
  from public.sales_customers c
  where c.user_id = v_user_id;

  if v_customer_name is not null then
    return jsonb_build_object(
      'status', 'customer_account',
      'display_name', v_customer_name
    );
  end if;

  return jsonb_build_object('status', 'existing_account');
end;
$$;
revoke all on function public.staff_invite_email_status(text) from public, anon;
grant execute on function public.staff_invite_email_status(text) to authenticated;
