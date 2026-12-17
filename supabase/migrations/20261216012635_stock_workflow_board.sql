create table private.stock_board_events (
  request_id uuid primary key,
  source_lot_id uuid not null references public.lots(id),
  production_run_id uuid references public.production_runs(id),
  output_lot_id uuid references public.lots(id),
  from_stage smallint not null check (from_stage between 1 and 4),
  to_stage smallint not null check (to_stage between 1 and 5),
  previous_entered_at timestamptz not null,
  entered_at timestamptz not null check (entered_at >= previous_entered_at),
  intent jsonb not null,
  actor_id uuid not null,
  actor_name text not null,
  check (abs(from_stage - to_stage) = 1),
  check ((to_stage >= 4) = (production_run_id is not null)),
  check ((to_stage = 5) = (output_lot_id is not null))
);

alter table private.stock_board_events enable row level security;
revoke all on private.stock_board_events from public, anon, authenticated;
create index stock_board_events_source_idx
  on private.stock_board_events (source_lot_id, entered_at desc, request_id desc);
create unique index stock_board_events_run_stage_idx
  on private.stock_board_events (production_run_id, to_stage)
  where production_run_id is not null;
create unique index stock_board_events_output_idx
  on private.stock_board_events (output_lot_id) where output_lot_id is not null;

-- Stock balances remain in the ledger. The board records queue changes until
-- production consumes the fruit and completion creates a separate output lot.
create view private.stock_board_fruit with (security_invoker = true) as
select l.id, l.code, l.product_name, l.location_name, l.expires_on, l.quantity,
  l.unit, l.created_at, l.preparation_batch_id,
  case when last_event.to_stage <= 3 then last_event.to_stage
       when l.preparation_batch_id is not null then 3 else 1 end as stage,
  coalesce(last_event.entered_at, l.created_at) as entered_at
from public.inventory_lots l
left join lateral (
  select e.to_stage, e.entered_at
  from private.stock_board_events e where e.source_lot_id = l.id
  order by e.entered_at desc, e.request_id desc limit 1
) last_event on true
where lower(trim(l.category_name)) in ('frutas', 'frutas recebidas')
  and l.production_run_id is null and l.quantity > 0;

create view private.stock_board_runs with (security_invoker = true) as
select r.id, r.code, i.source_lot_id, i.quantity, i.unit, l.product_name,
  coalesce(start_event.entered_at, r.created_at) as entered_at,
  (
    r.operational_status in ('preparing', 'in_progress') and r.revision = 0
    and r.procedure_version_id is null and r.machine_profile_id is null
    and r.quality_spec_id is null and r.operator_id is null
    and not exists (
      select 1 from public.production_inputs other
      where other.production_run_id = r.id and other.id <> i.id
    )
  ) as can_finish
from public.production_runs r
join lateral (
  select p.id, p.source_lot_id, p.quantity, p.unit
  from public.production_inputs p where p.production_run_id = r.id
  order by p.created_at, p.id limit 1
) i on true
join public.inventory_lots l on l.id = i.source_lot_id
left join private.stock_board_events start_event
  on start_event.production_run_id = r.id and start_event.to_stage = 4
where r.status = 'in_progress' and r.operational_status <> 'cancelled';

create view private.stock_board_frozen with (security_invoker = true) as
select l.id, l.code, l.product_name, l.location_name, l.expires_on, l.quantity,
  l.unit, coalesce(e.source_lot_id, l.id) as history_lot_id,
  coalesce(e.entered_at, l.created_at) as entered_at
from public.inventory_lots l
left join private.stock_board_events e on e.output_lot_id = l.id
where lower(trim(l.category_name)) = 'polpas prontas'
  and lower(trim(l.location_name)) like 'freezer %';

create view private.stock_board_frozen_exit with (security_invoker = true) as
select m.id, f.id as lot_id, f.history_lot_id, m.actor_name,
  m.created_at as exited_at, extract(epoch from m.created_at - f.entered_at) as seconds
from private.stock_board_frozen f
cross join lateral (
  select id, actor_name, created_at from public.stock_movements
  where lot_id = f.id and balance_after = 0 and quantity < 0
    and created_at >= f.entered_at
  order by created_at, id limit 1
) m;

revoke all on private.stock_board_fruit, private.stock_board_runs,
  private.stock_board_frozen, private.stock_board_frozen_exit from public, anon, authenticated;

create function private.stock_board_actor()
returns text language plpgsql stable set search_path = '' as $$
declare
  v_name text;
begin
  select display_name into v_name from public.staff_members
  where user_id = auth.uid() and active and role = 'admin' and onboarding_completed_at is not null;
  if not found then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  return v_name;
end;
$$;
revoke all on function private.stock_board_actor() from public, anon, authenticated;

create view private.stock_board_cards with (security_invoker = true) as
select id, id as history_lot_id, id as detail_lot_id,
  null::uuid as production_id, code, product_name, location_name,
  expires_on, quantity, unit, stage, entered_at, true as can_move,
  preparation_batch_id is null as can_return
from private.stock_board_fruit
union all
select id, source_lot_id, source_lot_id, id, code, product_name,
  null, null, quantity, unit, 4, entered_at, can_finish, false
from private.stock_board_runs
union all
select id, history_lot_id, id, null, code, product_name, location_name,
  expires_on, quantity, unit, 5, entered_at, false, false
from private.stock_board_frozen where quantity > 0;

revoke all on private.stock_board_cards from public, anon, authenticated;

create function private.stock_board_snapshot()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.stock_board_actor();
  return (
    with visits as (
      select from_stage as stage,
        extract(epoch from entered_at - previous_entered_at) as seconds
      from private.stock_board_events
      union all
      select 5, seconds from private.stock_board_frozen_exit
    ), stats as (
      select stage, count(*) as samples, round(avg(seconds)) as average_seconds
      from visits group by stage
    )
    select jsonb_build_object(
      'server_time', floor(extract(epoch from statement_timestamp()) * 1000),
      'cards', coalesce((select jsonb_agg(to_jsonb(c) order by c.entered_at, c.id) from private.stock_board_cards c), '[]'),
      'stats', coalesce((select jsonb_agg(to_jsonb(s)) from stats s), '[]')
    )
  );
end;
$$;

create function private.stock_board_history(p_lot_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_source_id uuid;
begin
  perform private.stock_board_actor();
  select coalesce(e.source_lot_id, p_lot_id) into v_source_id
  from public.lots l left join private.stock_board_events e on e.output_lot_id = l.id
  where l.id = p_lot_id;
  return (
    with timeline as (
      select l.id, null::smallint as from_stage,
        case when l.preparation_batch_id is not null then 3
             when lower(trim(l.category_name)) = 'polpas prontas'
               and lower(trim(l.location_name)) like 'freezer %' then 5
             else 1 end as to_stage,
        l.created_at as entered_at, null::numeric as seconds,
        coalesce(m.actor_name, s.display_name, 'Usuário não identificado') as actor_name,
        null::uuid as output_lot_id
      from public.inventory_lots l
      left join lateral (
        select actor_name from public.stock_movements
        where lot_id = l.id and kind in ('receipt', 'production_output', 'preparation_output')
        order by created_at, id limit 1
      ) m on true
      left join public.staff_members s on s.user_id = l.created_by
      where l.id = v_source_id and (
        lower(trim(l.category_name)) in ('frutas', 'frutas recebidas')
        or (lower(trim(l.category_name)) = 'polpas prontas'
          and lower(trim(l.location_name)) like 'freezer %')
      )
      union all
      select e.request_id, e.from_stage, e.to_stage, e.entered_at,
        extract(epoch from e.entered_at - e.previous_entered_at),
        e.actor_name, e.output_lot_id
      from private.stock_board_events e where e.source_lot_id = v_source_id
      union all
      select r.id, null, 4, r.created_at, null,
        coalesce(m.actor_name, 'Usuário não identificado'), null
      from public.production_runs r
      join public.production_inputs i on i.production_run_id = r.id
      join public.stock_movements m on m.id = i.movement_id
      where i.source_lot_id = v_source_id and not exists (
        select 1 from private.stock_board_events e
        where e.production_run_id = r.id and e.to_stage = 4
      )
      union all
      select e.id, 5, null, e.exited_at, e.seconds, e.actor_name, e.lot_id
      from private.stock_board_frozen_exit e where e.history_lot_id = v_source_id
    )
    select coalesce(jsonb_agg(to_jsonb(t) order by t.entered_at desc, t.id), '[]')
    from timeline t
  );
end;
$$;

create function private.move_stock_board(
  p_request_id uuid, p_lot_id uuid, p_production_id uuid,
  p_from_stage smallint, p_to_stage smallint, p_expected_quantity numeric, p_output jsonb
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_fruit private.stock_board_fruit;
  v_run private.stock_board_runs;
  v_saved private.stock_board_events;
  v_production_id uuid;
  v_output_lot_id uuid;
  v_previous_entered_at timestamptz;
  v_finished_variant uuid;
  v_entered_at timestamptz;
  v_intent jsonb;
begin
  v_actor_name := private.stock_board_actor();
  if p_request_id is null or p_lot_id is null or p_from_stage is null or p_to_stage is null
    or not ((p_from_stage = 1 and p_to_stage = 2)
      or (p_from_stage = 2 and p_to_stage in (1, 3))
      or (p_from_stage = 3 and p_to_stage in (2, 4))
      or (p_from_stage = 4 and p_to_stage = 5))
    or (p_from_stage = 4) <> (p_production_id is not null)
  then
    raise exception 'Escolha a etapa anterior ou a próxima etapa disponível.';
  end if;

  v_intent := jsonb_build_array(p_lot_id, p_production_id, p_from_stage, p_to_stage,
    p_expected_quantity, p_output);
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v_saved from private.stock_board_events where request_id = p_request_id;
  if found then
    if v_saved.actor_id <> v_actor or v_saved.intent is distinct from v_intent
    then raise exception 'Esta movimentação já foi registrada.'; end if;
    return coalesce(v_saved.output_lot_id, v_saved.production_run_id, v_saved.source_lot_id);
  end if;

  if p_from_stage < 4 then
    perform 1 from public.lots where id = p_lot_id for update;
    select * into v_fruit from private.stock_board_fruit where id = p_lot_id;
    if not found or v_fruit.stage <> p_from_stage then
      raise exception 'O lote mudou de etapa ou está sem saldo. Atualize o quadro.';
    end if;
    if p_to_stage > p_from_stage and v_fruit.expires_on is not null
      and v_fruit.expires_on < (now() at time zone 'America/Sao_Paulo')::date
    then raise exception 'Um lote vencido não pode avançar no quadro.'; end if;
    if v_fruit.preparation_batch_id is not null and p_to_stage < p_from_stage then
      raise exception 'Este lote já foi preparado e aguarda produção.';
    end if;
    if p_to_stage = 4 then
      if v_fruit.quantity is distinct from p_expected_quantity then
        raise exception 'O saldo mudou. Atualize o quadro antes de iniciar a produção.';
      end if;
      if exists (select 1 from public.production_runs where request_id = p_request_id) then
        raise exception 'Identificador de movimentação já utilizado.';
      end if;
      v_production_id := private.start_production(p_request_id, p_lot_id, v_fruit.quantity, now());
      update public.production_runs set operational_status = 'in_progress' where id = v_production_id;
    end if;
    v_previous_entered_at := v_fruit.entered_at;
  else
    perform 1 from public.production_runs where id = p_production_id for update;
    select * into v_run from private.stock_board_runs where id = p_production_id;
    if not found or v_run.source_lot_id <> p_lot_id or not v_run.can_finish then
      raise exception 'Esta ordem não pode ser finalizada pelo quadro. Atualize o estoque.';
    end if;
    if nullif(p_output->>'expires_on', '') is null then
      raise exception 'Informe a validade da polpa pronta.';
    end if;
    v_finished_variant := (p_output->>'variant_id')::uuid;
    if exists (select 1 from public.procedure_versions
                where output_variant_id = v_finished_variant and status = 'approved')
      or exists (select 1 from public.machine_profiles
                  where output_variant_id = v_finished_variant and status = 'approved')
      or exists (select 1 from public.quality_specs
                  where output_variant_id = v_finished_variant and status = 'approved')
    then raise exception 'Esta polpa possui um procedimento ou controle de qualidade aprovado.'; end if;
    if exists (select 1 from public.production_runs where completion_request_id = p_request_id) then
      raise exception 'Identificador de movimentação já utilizado.';
    end if;
    v_production_id := v_run.id;
    v_previous_entered_at := v_run.entered_at;
    v_output_lot_id := private.complete_production_legacy(
      p_request_id, v_run.id, jsonb_build_object(
        'variant_id', v_finished_variant, 'location_id', p_output->>'location_id',
        'quantity', p_output->>'quantity', 'unit', p_output->>'unit',
        'net_weight_kg', p_output->>'net_weight_kg', 'notes', p_output->>'notes',
        'expires_on', p_output->>'expires_on', 'completed_at', now()
      )
    );
    update public.production_runs set operational_status = 'completed' where id = v_run.id;
  end if;
  v_entered_at := clock_timestamp();
  insert into private.stock_board_events (
    request_id, source_lot_id, production_run_id, output_lot_id, from_stage,
    to_stage, previous_entered_at, entered_at, intent, actor_id, actor_name
  ) values (
    p_request_id, p_lot_id, v_production_id, v_output_lot_id, p_from_stage, p_to_stage,
    v_previous_entered_at, v_entered_at, v_intent, v_actor, v_actor_name
  );
  insert into public.audit_events (
    entity, record_id, action, before_data, after_data, reason, created_by, actor_name
  ) values (
    'lots', p_lot_id, 'STOCK_STAGE',
    jsonb_build_object('etapa', p_from_stage),
    jsonb_build_object('etapa', p_to_stage, 'ordem', v_production_id, 'lote_pronto', v_output_lot_id),
    'Movimentação no quadro de estoque', v_actor, v_actor_name
  );
  return coalesce(v_output_lot_id, v_production_id, p_lot_id);
end;
$$;

create function public.stock_board_snapshot()
returns jsonb language sql stable set search_path = '' as $$
  select private.stock_board_snapshot();
$$;
create function public.stock_board_history(p_lot_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select private.stock_board_history(p_lot_id);
$$;
create function public.move_stock_board(
  p_request_id uuid, p_lot_id uuid, p_production_id uuid,
  p_from_stage smallint, p_to_stage smallint, p_expected_quantity numeric, p_output jsonb
)
returns uuid language sql set search_path = '' as $$
  select private.move_stock_board(p_request_id, p_lot_id, p_production_id, p_from_stage, p_to_stage, p_expected_quantity, p_output);
$$;

revoke all on function private.stock_board_snapshot(), private.stock_board_history(uuid),
  private.move_stock_board(uuid, uuid, uuid, smallint, smallint, numeric, jsonb),
  public.stock_board_snapshot(), public.stock_board_history(uuid),
  public.move_stock_board(uuid, uuid, uuid, smallint, smallint, numeric, jsonb) from public, anon;
grant execute on function private.stock_board_snapshot(), private.stock_board_history(uuid),
  private.move_stock_board(uuid, uuid, uuid, smallint, smallint, numeric, jsonb),
  public.stock_board_snapshot(), public.stock_board_history(uuid),
  public.move_stock_board(uuid, uuid, uuid, smallint, smallint, numeric, jsonb) to authenticated;
