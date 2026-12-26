-- A conta da baixa passa a vir somente da forma de pagamento.
-- O account_id enviado pelo cliente é ignorado; se o método não tiver
-- conta padrão ativa, a operação falha com mensagem explícita.

create or replace function private.resolve_finance_account(
  p_account_id uuid,
  p_method text
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_method text := nullif(trim(coalesce(p_method, '')), '');
  v_method_name text;
  v_default uuid;
begin
  -- p_account_id permanece na assinatura para os chamadores atuais.
  -- Quando a forma de pagamento é informada, ela é a única fonte da conta.

  if v_method is not null then
    select m.name, m.default_account_id
      into v_method_name, v_default
    from public.payment_methods m
    where m.active
      and lower(trim(m.name)) = lower(v_method)
    limit 1;

    if v_method_name is null then
      raise exception 'Forma de pagamento indisponível.';
    end if;

    if v_default is null then
      raise exception
        'A forma de pagamento % não tem conta padrão. Vincule uma conta em Contas e pagamentos.',
        v_method_name;
    end if;

    select id into v_account
    from public.financial_accounts
    where id = v_default and active;

    if v_account is null then
      raise exception
        'A conta padrão da forma de pagamento % está indisponível. Vincule uma conta ativa em Contas e pagamentos.',
        v_method_name;
    end if;

    return v_account;
  end if;

  return private.default_finance_account();
end;
$$;
revoke all on function private.resolve_finance_account(uuid, text) from public, anon;
