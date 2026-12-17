-- Stage 1 already exists in the stock ledger. Give it a column in the board
-- while retaining the IDs and relative order of the existing columns.
select pg_advisory_xact_lock(hashtextextended('production_board_columns', 0));

alter table private.production_board_columns
  drop constraint production_board_columns_stage_check;

update private.production_board_columns set position = position + 1;

insert into private.production_board_columns (title, stage, position, is_default)
values ('Estoque de frutas', 1, 1, true);

alter table private.production_board_columns
  add constraint production_board_columns_stage_position_check
  check ((stage = 1 and position = 1 and is_default)
      or (stage between 2 and 5 and position > 1));

create or replace function private.save_production_board_column(
  p_column_id uuid, p_title text, p_stage smallint, p_target_id uuid
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_position integer;
  v_target_position integer;
begin
  perform private.stock_board_actor();
  perform pg_advisory_xact_lock(hashtextextended('production_board_columns', 0));
  if p_target_id is null and (p_title is null or char_length(trim(p_title)) not between 1 and 60) then
    raise exception 'Informe um título com até 60 caracteres.';
  end if;

  if p_column_id is null then
    if p_stage is null or p_stage not between 2 and 5 or p_target_id is not null then
      raise exception 'Selecione a etapa de produção desta coluna.';
    end if;
    insert into private.production_board_columns (title, stage, position)
    select trim(p_title), p_stage, coalesce(max(position), 0) + 1
    from private.production_board_columns;
    return;
  end if;

  select position into v_position from private.production_board_columns where id = p_column_id;
  if not found then raise exception 'Esta coluna não foi encontrada.'; end if;
  if v_position = 1 then raise exception 'Estoque de frutas é a primeira coluna da esteira.'; end if;
  if p_target_id is null then
    update private.production_board_columns set title = trim(p_title) where id = p_column_id;
    return;
  end if;
  select position into v_target_position from private.production_board_columns where id = p_target_id;
  if not found then raise exception 'A coluna de destino não foi encontrada.'; end if;
  if v_target_position = 1 then raise exception 'Estoque de frutas é a primeira coluna da esteira.'; end if;
  if v_position = v_target_position then return; end if;

  update private.production_board_columns
  set position = case when id = p_column_id then v_target_position
                      when v_position < v_target_position then position - 1
                      else position + 1 end
  where position between least(v_position, v_target_position) and greatest(v_position, v_target_position);
end;
$$;
