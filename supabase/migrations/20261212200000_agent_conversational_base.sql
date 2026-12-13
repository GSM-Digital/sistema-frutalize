-- Base do agente conversacional de IA.
-- O agente nunca usa service_role: todas as funções abaixo rodam com a sessão
-- do usuário (auth.uid()) e repetem as permissões das RPCs de negócio.
-- Escritas propostas pelo agente ficam pendentes em agent_actions e só são
-- executadas por agent_confirm_action, chamada por um clique humano na UI.

-- 1. Canal de origem na auditoria -------------------------------------------
alter table public.audit_events
  add column channel text not null default 'app'
    check (channel in ('app','agent','whatsapp','voice')),
  add column agent_run_id uuid;

create index audit_events_agent_run_idx on public.audit_events(agent_run_id)
  where agent_run_id is not null;

-- As RPCs existentes continuam inserindo auditoria sem conhecer o canal.
-- Quando uma confirmação do agente define frutalize.channel na transação,
-- todas as linhas de auditoria geradas nela recebem o canal e a ação de origem.
create function private.audit_events_channel() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_channel text := nullif(current_setting('frutalize.channel', true), '');
  v_run text := nullif(current_setting('frutalize.agent_run_id', true), '');
begin
  if v_channel is not null then new.channel := v_channel; end if;
  if v_run is not null and new.agent_run_id is null then
    new.agent_run_id := v_run::uuid;
  end if;
  return new;
end;
$$;
revoke all on function private.audit_events_channel() from public, anon, authenticated;

create trigger audit_events_channel
  before insert on public.audit_events
  for each row execute function private.audit_events_channel();

-- 2. Conversas ----------------------------------------------------------------
create table public.agent_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'Nova conversa' check (length(trim(title)) between 1 and 120),
  channel text not null default 'app' check (channel in ('app','whatsapp','voice')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agent_sessions_user_idx on public.agent_sessions(user_id, updated_at desc);

create table public.agent_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.agent_sessions(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','tool')),
  content jsonb not null check (octet_length(content::text) <= 65536),
  created_at timestamptz not null default now()
);
create index agent_messages_session_idx on public.agent_messages(session_id, created_at);

-- 3. Propostas de escrita (Human-in-the-Loop) ---------------------------------
create table public.agent_actions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.agent_sessions(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null unique default gen_random_uuid(),
  tool text not null check (tool in
    ('receive_delivery','move_stock','save_catalog','preparation_start','preparation_finish')),
  args jsonb not null check (jsonb_typeof(args) = 'object' and octet_length(args::text) <= 32768),
  summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object'),
  status text not null default 'pending'
    check (status in ('pending','confirmed','cancelled','failed')),
  -- 'confirmation': proposta aguardou clique humano. 'direct': modo livre
  -- (AGENT_REQUIRE_CONFIRMATION=false), executada no mesmo pedido do agente.
  execution_mode text not null default 'confirmation'
    check (execution_mode in ('confirmation','direct')),
  result jsonb,
  error text check (error is null or length(error) <= 1000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  check (status <> 'confirmed' or confirmed_at is not null),
  check (status <> 'cancelled' or cancelled_at is not null)
);
create index agent_actions_user_idx on public.agent_actions(user_id, created_at desc);
create index agent_actions_pending_idx on public.agent_actions(user_id) where status = 'pending';

-- RLS estrita por usuário. Ninguém lê conversas ou propostas de outra pessoa,
-- nem administradores. Propostas só mudam pelas funções abaixo.
alter table public.agent_sessions enable row level security;
alter table public.agent_messages enable row level security;
alter table public.agent_actions enable row level security;
revoke all on public.agent_sessions, public.agent_messages, public.agent_actions
  from public, anon, authenticated;
grant select, insert on public.agent_sessions, public.agent_messages to authenticated;
grant update (title, updated_at) on public.agent_sessions to authenticated;
grant select on public.agent_actions to authenticated;

create policy agent_sessions_own_read on public.agent_sessions
  for select to authenticated using (user_id = (select auth.uid()));
create policy agent_sessions_own_insert on public.agent_sessions
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.can_operate_production()));
create policy agent_sessions_own_update on public.agent_sessions
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy agent_messages_own_read on public.agent_messages
  for select to authenticated using (user_id = (select auth.uid()));
create policy agent_messages_own_insert on public.agent_messages
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.agent_sessions s
      where s.id = session_id and s.user_id = (select auth.uid()))
  );

create policy agent_actions_own_read on public.agent_actions
  for select to authenticated using (user_id = (select auth.uid()));

-- 4. Criar proposta -------------------------------------------------------------
-- O request_id nasce aqui, no servidor, e é reutilizado na confirmação. Assim
-- duplo clique ou nova tentativa devolvem o mesmo resultado da RPC de negócio.
create function public.agent_propose_action(
  p_session_id uuid, p_tool text, p_args jsonb, p_summary jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_action public.agent_actions;
begin
  if v_user is null or not public.can_operate_production() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_tool is null or p_tool not in
    ('receive_delivery','move_stock','save_catalog','preparation_start','preparation_finish') then
    raise exception 'Ação do assistente não reconhecida.';
  end if;
  if p_tool in ('receive_delivery','move_stock','save_catalog') and not public.can_manage_inventory() then
    raise exception 'Seu acesso não permite esta ação.' using errcode = '42501';
  end if;
  if p_args is null or jsonb_typeof(p_args) <> 'object' or octet_length(p_args::text) > 32768 then
    raise exception 'Dados da proposta inválidos.';
  end if;
  -- O PIN do operador nunca é guardado nem trafega pelo modelo.
  if p_args ? 'pin' or p_args::text ~* '"pin"\s*:' then
    raise exception 'O PIN é informado somente na confirmação, fora da conversa.';
  end if;
  if p_summary is not null and jsonb_typeof(p_summary) <> 'object' then
    raise exception 'Resumo da proposta inválido.';
  end if;
  if p_session_id is not null and not exists (
    select 1 from public.agent_sessions where id = p_session_id and user_id = v_user
  ) then
    raise exception 'Conversa não encontrada.';
  end if;

  insert into public.agent_actions(session_id, user_id, tool, args, summary)
  values (p_session_id, v_user, p_tool, p_args, coalesce(p_summary, '{}'::jsonb))
  returning * into v_action;

  return jsonb_build_object(
    'id', v_action.id,
    'request_id', v_action.request_id,
    'status', v_action.status,
    'expires_at', v_action.expires_at
  );
end;
$$;
revoke all on function public.agent_propose_action(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.agent_propose_action(uuid, text, jsonb, jsonb) to authenticated;

-- 5. Confirmar proposta -------------------------------------------------------
-- Chamado somente pelo clique humano (rota de confirmação), nunca pelo modelo.
-- Executa a RPC real com o request_id salvo e marca a auditoria como 'agent'.
create function public.agent_confirm_action(p_action_id uuid, p_pin text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_action public.agent_actions;
  v_result jsonb;
  v_id uuid;
  v_error text;
  v_name text;
begin
  if v_user is null or not public.can_operate_production() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  select * into v_action from public.agent_actions
    where id = p_action_id and user_id = v_user for update;
  if not found then raise exception 'Proposta não encontrada.'; end if;

  if v_action.status = 'confirmed' then
    return jsonb_build_object('ok', true, 'status', 'confirmed', 'result', v_action.result);
  end if;
  if v_action.status <> 'pending' then
    return jsonb_build_object('ok', false, 'status', v_action.status,
      'error', coalesce(v_action.error, 'Esta proposta não está mais pendente.'));
  end if;
  if v_action.expires_at < now() then
    update public.agent_actions
      set status = 'cancelled', cancelled_at = now(), error = 'Proposta expirada.'
      where id = v_action.id;
    return jsonb_build_object('ok', false, 'status', 'cancelled', 'error', 'Proposta expirada.');
  end if;
  if v_action.tool like 'preparation_%' then
    if p_pin is null or p_pin !~ '^[0-9]{4}$' then
      return jsonb_build_object('ok', false, 'status', 'pending',
        'error', 'Informe o PIN do operador no terminal para confirmar.');
    end if;
  elsif p_pin is not null then
    raise exception 'Esta ação não usa PIN.';
  end if;

  perform set_config('frutalize.channel', 'agent', true);
  perform set_config('frutalize.agent_run_id', v_action.id::text, true);

  begin
    if v_action.tool = 'receive_delivery' then
      v_id := private.receive_delivery(v_action.request_id, v_action.args);
      v_result := jsonb_build_object('receipt_id', v_id);
    elsif v_action.tool = 'move_stock' then
      v_id := private.move_stock(
        v_action.request_id,
        (v_action.args->>'lot_id')::uuid,
        v_action.args->>'kind',
        (v_action.args->>'quantity')::numeric,
        coalesce(v_action.args->>'reason', ''),
        least(coalesce((v_action.args->>'operated_at')::timestamptz, now()), now())
      );
      v_result := jsonb_build_object('movement_id', v_id);
    elsif v_action.tool = 'save_catalog' then
      v_id := private.save_catalog(
        v_action.args->>'entity',
        nullif(v_action.args->>'id', '')::uuid,
        coalesce(v_action.args->'values', '{}'::jsonb),
        coalesce(v_action.args->>'reason', 'Cadastro pelo assistente de IA')
      );
      v_result := jsonb_build_object('catalog_id', v_id);
    elsif v_action.tool = 'preparation_start' then
      v_result := private.preparation_command(
        v_action.request_id, null, 'start',
        v_action.args || jsonb_build_object('pin', p_pin));
    else
      v_result := private.preparation_command(
        v_action.request_id, (v_action.args->>'batchId')::uuid, 'finish',
        (v_action.args - 'batchId') || jsonb_build_object('pin', p_pin));
    end if;
  exception when others then
    get stacked diagnostics v_error = message_text;
    update public.agent_actions
      set status = 'failed', error = left(v_error, 1000)
      where id = v_action.id;
    return jsonb_build_object('ok', false, 'status', 'failed', 'error', v_error);
  end;

  -- PIN incorreto ou bloqueado: a proposta continua pendente para nova tentativa.
  if v_action.tool like 'preparation_%'
    and not coalesce((v_result->>'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'status', 'pending',
      'error', coalesce(v_result->>'error', 'Não foi possível confirmar.'));
  end if;

  update public.agent_actions
    set status = 'confirmed', confirmed_at = now(), result = v_result, error = null
    where id = v_action.id;

  select display_name into v_name from public.staff_members where user_id = v_user;
  insert into public.audit_events(entity, record_id, action, before_data, after_data,
    reason, created_by, actor_name)
  values ('agent_actions', v_action.id, 'CONFIRM',
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'confirmed', 'tool', v_action.tool,
      'execution_mode', v_action.execution_mode,
      'request_id', v_action.request_id, 'result', v_result),
    case when v_action.execution_mode = 'direct'
      then 'Ação executada diretamente pelo assistente de IA (modo livre)'
      else 'Ação proposta pelo assistente de IA e confirmada pelo usuário' end,
    v_user, coalesce(v_name, 'Usuário'));

  return jsonb_build_object('ok', true, 'status', 'confirmed', 'result', v_result);
end;
$$;
revoke all on function public.agent_confirm_action(uuid, text) from public, anon;
grant execute on function public.agent_confirm_action(uuid, text) to authenticated;

-- 6. Cancelar proposta --------------------------------------------------------
create function public.agent_cancel_action(p_action_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_action public.agent_actions;
begin
  if auth.uid() is null then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  select * into v_action from public.agent_actions
    where id = p_action_id and user_id = auth.uid() for update;
  if not found then raise exception 'Proposta não encontrada.'; end if;
  if v_action.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'status', 'cancelled');
  end if;
  if v_action.status <> 'pending' then
    return jsonb_build_object('ok', false, 'status', v_action.status,
      'error', 'Somente propostas pendentes podem ser canceladas.');
  end if;
  -- O cancelamento fica registrado, com o motivo opcional, sem chamar o modelo.
  update public.agent_actions set status = 'cancelled', cancelled_at = now(),
    error = left(nullif(trim(coalesce(p_reason, '')), ''), 1000)
    where id = v_action.id;
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$$;
revoke all on function public.agent_cancel_action(uuid, text) from public, anon;
grant execute on function public.agent_cancel_action(uuid, text) to authenticated;

-- 7. Modo livre (AGENT_REQUIRE_CONFIRMATION=false) ---------------------------
-- Executa no mesmo pedido, sem cartão de confirmação, mas com o mesmo caminho
-- auditável: grava a ação em agent_actions (execution_mode='direct'), usa um
-- request_id gerado no servidor e marca channel='agent' na auditoria.
-- As permissões são as mesmas da proposta e da RPC de negócio. Preparo continua
-- exigindo o PIN do operador, informado fora do modelo; sem PIN, fica pendente.
create function public.agent_execute_action(
  p_session_id uuid, p_tool text, p_args jsonb, p_summary jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_proposal jsonb;
  v_outcome jsonb;
  v_id uuid;
begin
  v_proposal := public.agent_propose_action(p_session_id, p_tool, p_args, p_summary);
  v_id := (v_proposal->>'id')::uuid;
  update public.agent_actions set execution_mode = 'direct' where id = v_id;
  if p_tool like 'preparation_%' then
    return jsonb_build_object('ok', false, 'status', 'pending', 'id', v_id,
      'request_id', v_proposal->>'request_id',
      'error', 'O preparo exige o PIN do operador, informado na tela de confirmação.');
  end if;
  v_outcome := public.agent_confirm_action(v_id, null);
  return v_outcome || jsonb_build_object('id', v_id, 'request_id', v_proposal->>'request_id');
end;
$$;
revoke all on function public.agent_execute_action(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.agent_execute_action(uuid, text, jsonb, jsonb) to authenticated;
