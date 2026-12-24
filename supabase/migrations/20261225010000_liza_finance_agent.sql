-- Liza no Financeiro: anexos privados de comprovantes, lançamentos pelo
-- assistente e agregação da Esteira para sugerir premissas de custo.
-- Migration idempotente.

alter table public.private_attachments
  drop constraint if exists private_attachments_mime_type_check;
alter table public.private_attachments
  add constraint private_attachments_mime_type_check
  check (
    mime_type in (
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf'
    )
  );

alter table public.private_attachments
  drop constraint if exists private_attachments_kind_check;
alter table public.private_attachments
  add constraint private_attachments_kind_check
  check (kind in ('document', 'quality', 'invoice', 'preparation', 'finance'));

alter table public.private_attachments
  drop constraint if exists private_attachments_origin_check;
alter table public.private_attachments
  add constraint private_attachments_origin_check
  check (
    (receipt_id is not null and board_move_id is null)
    or (receipt_id is null and board_move_id is not null and lot_id is not null)
    or (
      receipt_id is null
      and board_move_id is null
      and lot_id is null
      and kind = 'finance'
    )
  );

create table if not exists public.financial_title_attachments (
  title_id uuid not null references public.financial_titles(id),
  attachment_id uuid not null references public.private_attachments(id),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (title_id, attachment_id),
  unique (attachment_id)
);

alter table public.financial_title_attachments enable row level security;
revoke all on public.financial_title_attachments from public, anon, authenticated;

alter table public.financial_titles
  add column if not exists voided_at timestamptz;

create or replace function private.operations_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'financial_titles'
     and tg_op = 'UPDATE'
     and current_setting('frutalize.allow_finance_correction', true) = 'on' then
    return new;
  end if;
  raise exception 'Histórico imutável; registre um evento compensatório.';
end;
$$;

create or replace function private.finance_object_allowed(p_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.can_manage_inventory() and p_name ~ (
    '^finance/' || auth.uid()::text || '/[a-f0-9-]{36}\.(pdf|png|jpg|jpeg|webp)$'
  );
$$;
revoke all on function private.finance_object_allowed(text) from public, anon;
grant execute on function private.finance_object_allowed(text) to authenticated;

create or replace function private.finance_object_unlinked(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.finance_object_allowed(p_name)
    and not exists (
      select 1 from public.private_attachments where object_name = p_name
    );
$$;
revoke all on function private.finance_object_unlinked(text) from public, anon;
grant execute on function private.finance_object_unlinked(text) to authenticated;

do $$ begin
  if to_regclass('storage.buckets') is not null then
    execute $storage$
      update storage.buckets
      set allowed_mime_types = array[
        'image/jpeg', 'image/png', 'image/webp', 'application/pdf'
      ]
      where id = 'frutalize-receipts'
    $storage$;
  end if;
  if to_regclass('storage.objects') is not null then
    execute $policy$
      drop policy if exists finance_attachment_insert on storage.objects
    $policy$;
    execute $policy$
      create policy finance_attachment_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'frutalize-receipts'
        and private.finance_object_allowed(name)
      )
    $policy$;
    execute $policy$
      drop policy if exists finance_attachment_cleanup on storage.objects
    $policy$;
    execute $policy$
      create policy finance_attachment_cleanup on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'frutalize-receipts'
        and private.finance_object_unlinked(name)
        and created_at < now() - interval '24 hours'
      )
    $policy$;
  end if;
end $$;

create or replace function public.finance_register_attachment(
  p_attachment_id uuid,
  p_object_name text,
  p_mime_type text,
  p_size_bytes bigint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_attachment_id is null
     or p_object_name is distinct from (
       'finance/' || v_actor::text || '/' || p_attachment_id::text || '.' ||
       case p_mime_type
         when 'application/pdf' then 'pdf'
         when 'image/png' then 'png'
         when 'image/webp' then 'webp'
         else 'jpg'
       end
     )
     or p_mime_type not in (
       'image/jpeg', 'image/png', 'image/webp', 'application/pdf'
     )
     or p_size_bytes is null
     or p_size_bytes < 1
     or p_size_bytes > 10485760 then
    raise exception 'Comprovante inválido.';
  end if;
  insert into public.private_attachments(
    id, receipt_id, bucket_id, object_name, mime_type, size_bytes, created_by, kind
  ) values (
    p_attachment_id, null, 'frutalize-receipts', p_object_name, p_mime_type,
    p_size_bytes, v_actor, 'finance'
  );
  return p_attachment_id;
end;
$$;
revoke all on function public.finance_register_attachment(uuid, text, text, bigint)
  from public, anon;
grant execute on function public.finance_register_attachment(uuid, text, text, bigint)
  to authenticated;

create or replace function private.finance_title_paid(p_title_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case when reversal_of is null then amount else -amount end), 0)
  from public.financial_settlements
  where title_id = p_title_id;
$$;
revoke all on function private.finance_title_paid(uuid) from public, anon;

create or replace function private.finance_link_attachments(
  p_title_id uuid,
  p_attachment_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
begin
  if p_attachment_ids is null then
    return;
  end if;
  foreach v_id in array p_attachment_ids loop
    perform 1
    from public.private_attachments
    where id = v_id
      and kind = 'finance'
      and created_by = v_actor;
    if not found then
      raise exception 'Comprovante indisponível para este lançamento.';
    end if;
    insert into public.financial_title_attachments(title_id, attachment_id, created_by)
    values (p_title_id, v_id, v_actor)
    on conflict (attachment_id) do nothing;
  end loop;
end;
$$;
revoke all on function private.finance_link_attachments(uuid, uuid[]) from public, anon;

create or replace function public.finance_agent_create_entry(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_kind text := p_data->>'kind';
  v_description text := trim(coalesce(p_data->>'description', ''));
  v_amount numeric;
  v_competence date;
  v_due date;
  v_paid boolean := coalesce((p_data->>'paid')::boolean, false);
  v_paid_on date;
  v_category text := nullif(trim(coalesce(p_data->>'expense_category', '')), '');
  v_method text := nullif(trim(coalesce(p_data->>'payment_method', '')), '');
  v_notes text := nullif(trim(coalesce(p_data->>'payment_notes', '')), '');
  v_invoice text := nullif(trim(coalesce(p_data->>'invoice_reference', '')), '');
  v_account uuid := nullif(p_data->>'account_id', '')::uuid;
  v_title uuid := gen_random_uuid();
  v_settlement uuid := gen_random_uuid();
  v_attachments uuid[];
begin
  if v_actor is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if v_kind not in ('payable', 'receivable') then
    raise exception 'Informe se o lançamento é entrada ou saída.';
  end if;
  if length(v_description) not between 3 and 240 then
    raise exception 'Descreva o lançamento com 3 a 240 caracteres.';
  end if;
  v_amount := (p_data->>'amount')::numeric;
  if v_amount is null or v_amount <= 0 or v_amount > 999999999
     or v_amount <> round(v_amount, 2) then
    raise exception 'Informe um valor válido.';
  end if;
  v_competence := coalesce(nullif(p_data->>'competence_on', '')::date, v_today);
  if v_competence < '1900-01-01'::date then
    raise exception 'Data de competência inválida.';
  end if;
  if v_kind = 'payable' then
    if v_category is null or v_category not in (
      'funcionarios', 'energia', 'manutencao', 'embalagens', 'materia_prima', 'outras'
    ) then
      raise exception 'Escolha uma categoria de despesa válida.';
    end if;
  else
    v_category := null;
  end if;
  if v_method is not null and length(v_method) > 80 then
    raise exception 'Forma de pagamento inválida.';
  end if;
  if v_notes is not null and length(v_notes) > 240 then
    raise exception 'Observação de pagamento inválida.';
  end if;
  if v_invoice is not null and length(v_invoice) > 80 then
    raise exception 'Referência do comprovante inválida.';
  end if;
  if v_paid then
    v_paid_on := coalesce(nullif(p_data->>'paid_on', '')::date, v_competence);
    if v_paid_on is null or v_paid_on > v_today or v_paid_on < '1900-01-01'::date then
      raise exception 'A data do pagamento não pode estar no futuro.';
    end if;
    v_due := v_paid_on;
  else
    v_due := nullif(p_data->>'due_on', '')::date;
    if v_due is null or v_due < '1900-01-01'::date then
      raise exception 'Informe o vencimento do lançamento em aberto.';
    end if;
  end if;

  insert into public.financial_titles(
    id, kind, description, amount, competence_on, due_on, created_by,
    expense_category, payment_method, payment_notes, invoice_reference
  ) values (
    v_title, v_kind, v_description, v_amount, v_competence, v_due, v_actor,
    v_category, v_method, v_notes, v_invoice
  );

  if jsonb_typeof(p_data->'attachment_ids') = 'array' then
    select coalesce(array_agg(value::uuid), '{}')
      into v_attachments
    from jsonb_array_elements_text(p_data->'attachment_ids');
    perform private.finance_link_attachments(v_title, v_attachments);
  end if;

  if v_paid then
    if v_account is null then
      v_account := private.default_finance_account();
    else
      perform 1 from public.financial_accounts where id = v_account and active;
      if not found then
        raise exception 'Conta indisponível.';
      end if;
    end if;
    insert into public.financial_settlements(
      id, title_id, account_id, amount, paid_on, created_by
    ) values (
      v_settlement, v_title, v_account, v_amount, v_paid_on, v_actor
    );
  end if;

  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason, created_by, actor_name
  ) values (
    'financial_titles', v_title, 'INSERT', null,
    jsonb_build_object(
      'kind', v_kind, 'description', v_description, 'amount', v_amount,
      'paid', v_paid, 'expense_category', v_category
    ),
    'Lançamento registrado pela Liza',
    v_actor,
    (select display_name from public.staff_members where user_id = v_actor)
  );

  return jsonb_build_object(
    'id', v_title,
    'kind', v_kind,
    'description', v_description,
    'amount', v_amount,
    'competence_on', v_competence,
    'due_on', v_due,
    'paid', v_paid,
    'paid_on', v_paid_on,
    'expense_category', v_category,
    'invoice_reference', v_invoice,
    'settlement_id', case when v_paid then v_settlement else null end
  );
end;
$$;
revoke all on function public.finance_agent_create_entry(jsonb) from public, anon;
grant execute on function public.finance_agent_create_entry(jsonb) to authenticated;

create or replace function public.finance_agent_list_recent(p_limit integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 20);
begin
  if auth.uid() is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(row_data order by created_at desc)
    from (
      select
        t.created_at,
        jsonb_build_object(
          'id', t.id,
          'kind', t.kind,
          'description', t.description,
          'amount', t.amount,
          'competence_on', t.competence_on,
          'due_on', t.due_on,
          'expense_category', t.expense_category,
          'payment_method', t.payment_method,
          'invoice_reference', t.invoice_reference,
          'paid_amount', private.finance_title_paid(t.id),
          'remaining_amount', t.amount - private.finance_title_paid(t.id),
          'voided', t.voided_at is not null,
          'attachment_ids', coalesce((
            select jsonb_agg(a.attachment_id)
            from public.financial_title_attachments a
            where a.title_id = t.id
          ), '[]'::jsonb)
        ) as row_data
      from public.financial_titles t
      where t.voided_at is null
      order by t.created_at desc
      limit v_limit
    ) listed
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.finance_agent_list_recent(integer) from public, anon;
grant execute on function public.finance_agent_list_recent(integer) to authenticated;

create or replace function public.finance_agent_correct_entry(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_title public.financial_titles;
  v_paid numeric;
  v_settlement public.financial_settlements;
  v_amount numeric;
  v_description text;
  v_due date;
  v_competence date;
  v_category text;
  v_void boolean := coalesce((p_data->>'void')::boolean, false);
begin
  if v_actor is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  select * into v_title
  from public.financial_titles
  where id = (p_data->>'title_id')::uuid
  for update;
  if not found or v_title.voided_at is not null then
    raise exception 'Lançamento não encontrado.';
  end if;
  if v_title.source_type is not null or v_title.lot_id is not null then
    raise exception 'Este lançamento veio de outra origem e não pode ser alterado pela Liza.';
  end if;

  v_paid := private.finance_title_paid(v_title.id);
  if v_paid > 0 then
    for v_settlement in
      select s.*
      from public.financial_settlements s
      where s.title_id = v_title.id
        and s.reversal_of is null
        and not exists (
          select 1 from public.financial_settlements r where r.reversal_of = s.id
        )
    loop
      insert into public.financial_settlements(
        title_id, account_id, amount, paid_on, reversal_of, created_by
      ) values (
        v_settlement.title_id, v_settlement.account_id, v_settlement.amount,
        v_today, v_settlement.id, v_actor
      );
    end loop;
  end if;

  perform set_config('frutalize.allow_finance_correction', 'on', true);

  if v_void then
    update public.financial_titles
    set voided_at = now()
    where id = v_title.id;
    return jsonb_build_object('id', v_title.id, 'voided', true);
  end if;

  v_description := coalesce(nullif(trim(p_data->>'description'), ''), v_title.description);
  if length(v_description) not between 3 and 240 then
    raise exception 'Descreva o lançamento com 3 a 240 caracteres.';
  end if;
  v_amount := coalesce((p_data->>'amount')::numeric, v_title.amount);
  if v_amount <= 0 or v_amount <> round(v_amount, 2) then
    raise exception 'Informe um valor válido.';
  end if;
  v_competence := coalesce(nullif(p_data->>'competence_on', '')::date, v_title.competence_on);
  v_due := coalesce(nullif(p_data->>'due_on', '')::date, v_title.due_on);
  v_category := coalesce(nullif(p_data->>'expense_category', ''), v_title.expense_category);
  if v_title.kind = 'payable' and (
    v_category is null or v_category not in (
      'funcionarios', 'energia', 'manutencao', 'embalagens', 'materia_prima', 'outras'
    )
  ) then
    raise exception 'Escolha uma categoria de despesa válida.';
  end if;

  update public.financial_titles
  set description = v_description,
      amount = v_amount,
      competence_on = v_competence,
      due_on = v_due,
      expense_category = case when kind = 'payable' then v_category else null end,
      payment_method = coalesce(nullif(trim(p_data->>'payment_method'), ''), payment_method),
      payment_notes = coalesce(nullif(trim(p_data->>'payment_notes'), ''), payment_notes),
      invoice_reference = coalesce(nullif(trim(p_data->>'invoice_reference'), ''), invoice_reference)
  where id = v_title.id;

  if coalesce((p_data->>'paid')::boolean, false) then
    insert into public.financial_settlements(
      title_id, account_id, amount, paid_on, created_by
    ) values (
      v_title.id,
      coalesce(nullif(p_data->>'account_id', '')::uuid, private.default_finance_account()),
      v_amount,
      coalesce(nullif(p_data->>'paid_on', '')::date, v_today),
      v_actor
    );
  end if;

  return jsonb_build_object(
    'id', v_title.id,
    'description', v_description,
    'amount', v_amount,
    'voided', false
  );
end;
$$;
revoke all on function public.finance_agent_correct_entry(jsonb) from public, anon;
grant execute on function public.finance_agent_correct_entry(jsonb) to authenticated;

create or replace function public.finance_production_cost_facts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_month_start date := date_trunc('month', v_today)::date;
  v_samples jsonb;
  v_filtered jsonb;
  v_median numeric;
  v_minutes_per_pack numeric;
  v_packs_per_hour numeric;
  v_month_packs numeric;
  v_sample_count integer;
  v_filtered_count integer;
begin
  if auth.uid() is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;

  with samples as (
    select
      e.output_lot_id,
      l.initial_quantity as packs,
      extract(epoch from (e.entered_at - e.previous_entered_at)) / 60.0 as minutes,
      (e.entered_at at time zone 'America/Sao_Paulo')::date as finished_on
    from private.stock_board_events e
    join public.lots l on l.id = e.output_lot_id
    where e.from_stage = 4
      and e.to_stage = 5
      and e.output_lot_id is not null
      and l.initial_quantity > 0
      and e.entered_at > e.previous_entered_at
  ),
  stats as (
    select percentile_cont(0.5) within group (
      order by minutes / packs
    ) as median_mpp
    from samples
    where packs > 0 and minutes > 0
  ),
  filtered as (
    select s.*
    from samples s
    cross join stats
    where s.minutes <= 8 * 60
      and (
        stats.median_mpp is null
        or (s.minutes / s.packs) between stats.median_mpp / 3.0 and stats.median_mpp * 3.0
      )
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object(
      'packs', packs, 'minutes', round(minutes::numeric, 3), 'finished_on', finished_on
    )), '[]'::jsonb) from samples),
    (select coalesce(jsonb_agg(jsonb_build_object(
      'packs', packs, 'minutes', round(minutes::numeric, 3), 'finished_on', finished_on
    )), '[]'::jsonb) from filtered),
    (select median_mpp from stats),
    (select count(*) from samples),
    (select count(*) from filtered),
    (select case when sum(packs) > 0 then sum(minutes) / sum(packs) end from filtered),
    (select coalesce(sum(packs), 0) from samples where finished_on >= v_month_start)
  into
    v_samples, v_filtered, v_median, v_sample_count, v_filtered_count,
    v_minutes_per_pack, v_month_packs;

  if v_minutes_per_pack is not null and v_minutes_per_pack > 0 then
    v_packs_per_hour := round((60.0 / v_minutes_per_pack)::numeric, 3);
    v_minutes_per_pack := round(v_minutes_per_pack, 3);
  end if;

  return jsonb_build_object(
    'sample_count', coalesce(v_sample_count, 0),
    'filtered_count', coalesce(v_filtered_count, 0),
    'outlier_count', coalesce(v_sample_count, 0) - coalesce(v_filtered_count, 0),
    'median_minutes_per_pack', v_median,
    'minutes_per_pack', v_minutes_per_pack,
    'packs_per_hour', v_packs_per_hour,
    'monthly_pack_volume', case when v_month_packs > 0 then v_month_packs else null end,
    'samples', v_samples,
    'filtered', v_filtered
  );
end;
$$;
revoke all on function public.finance_production_cost_facts() from public, anon;
grant execute on function public.finance_production_cost_facts() to authenticated;

do $$
declare
  v_snapshot text := replace(
    pg_get_functiondef('private.operations_snapshot(text)'::regprocedure),
    chr(13) || chr(10),
    chr(10)
  );
  v_anchor text := $anchor$        )
      );
    v_result:=v_result||jsonb_build_object('attachments',v_rows);$anchor$;
  v_void_anchor text := $anchor$        from public.financial_settlements where title_id = t.id
      ) p;$anchor$;
begin
  if strpos(v_snapshot, 'financial_title_attachments') = 0 then
    if strpos(v_snapshot, v_anchor) = 0 then
      raise exception 'A consulta de anexos financeiros não corresponde à versão esperada.';
    end if;
    v_snapshot := replace(
      v_snapshot,
      v_anchor,
      $change$        )
      );
    v_result:=v_result||jsonb_build_object('attachments',v_rows);
    select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc), '[]'::jsonb) into v_rows
      from public.private_attachments a
      join public.financial_title_attachments l on l.attachment_id = a.id
      where a.kind = 'finance';
    v_result:=v_result||jsonb_build_object(
      'attachments',
      coalesce(v_result->'attachments', '[]'::jsonb) || coalesce(v_rows, '[]'::jsonb)
    );$change$
    );
  end if;
  if strpos(v_snapshot, 't.voided_at is null') = 0 then
    if strpos(v_snapshot, v_void_anchor) = 0 then
      raise exception 'A consulta de títulos financeiros não corresponde à versão esperada.';
    end if;
    v_snapshot := replace(
      v_snapshot,
      v_void_anchor,
      $change$        from public.financial_settlements where title_id = t.id
      ) p
      where t.voided_at is null;$change$
    );
  end if;
  execute v_snapshot;
end $$;
