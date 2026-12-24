"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  moveProductionCard,
  saveProductionColumn,
} from "@/app/dashboard/esteira/actions";
import { Icon } from "@/components/inventory/icon";
import { ReceiptPhoto } from "@/components/inventory/receipt-photo";
import { quantity, shortDate } from "@/lib/inventory/format";
import { estimatePreparationWaste } from "@/lib/inventory/preparation-weight";
import {
  stockStageDuration,
  customizableProductionStages,
  stockStages,
  type ProductionCard,
  type ProductionColumn,
  type StockBoardData,
} from "@/lib/inventory/stock-board";
import {
  formatShelfLifeMonths,
  resolvedShelfLifeMonths,
  suggestedFrozenExpiry,
} from "@/lib/inventory/shelf-life";
import {
  plannedInputConsumption,
  recipeForProduction,
} from "@/lib/inventory/product-inputs";
import type { ProductionInputNeed } from "@/lib/inventory/types";
import { businessDate } from "@/lib/inventory/validation";
import {
  stockItemsNavigationLink,
  stockPackagingNavigationLink,
} from "@/lib/navigation";
import styles from "./stock-board.module.css";

type Choice = { id: string; name: string };
type PulpPackaging = Choice & {
  productId: string;
  unitWeightKg: number | null;
  shelfLifeMonths: number | null;
};

const nextLabels = {
  1: "Enviar para preparação",
  2: "Concluir preparo",
  3: "Iniciar produção",
  4: "Registrar polpa pronta",
} as const;

type PendingMove = {
  card: ProductionCard;
  target: ProductionColumn;
  requestId: string | null;
};

type Dragged = { card: ProductionCard } | { column: ProductionColumn };

function canMove(
  card: ProductionCard,
  target: ProductionColumn,
  today: string,
) {
  const stage = target.stage;
  if (target.id === card.column_id) return false;
  if (stage === card.stage) return true;
  if (!card.can_move || Math.abs(stage - card.stage) !== 1) return false;
  if (stage < card.stage) return card.can_return;
  return card.stage === 4 || !card.expires_on || card.expires_on >= today;
}

function positionColumnMenu(trigger: HTMLButtonElement, menuId: string) {
  const menu = document.getElementById(menuId);
  if (!menu) return;

  const { right, top, bottom } = trigger.getBoundingClientRect();
  const viewportHeight = document.documentElement.clientHeight;
  const spaceBelow = viewportHeight - bottom;
  const openAbove = spaceBelow < 156 && top > spaceBelow;
  menu.style.setProperty("--trigger-right", `${right}px`);
  menu.style.top = openAbove ? "auto" : `${bottom + 6}px`;
  menu.style.bottom = openAbove ? `${viewportHeight - top + 6}px` : "auto";
  menu.style.maxHeight = `${(openAbove ? top : spaceBelow) - 14}px`;
}

export function StockBoard({
  data,
  today,
  products,
  productsWithoutPackaging,
  categoryHasPackaging,
  freezers,
  requestedOrder,
  productInputs = [],
}: {
  data: StockBoardData;
  today: string;
  products: PulpPackaging[];
  productsWithoutPackaging: (Choice & { has_variants: boolean })[];
  categoryHasPackaging: boolean;
  freezers: Choice[];
  requestedOrder?: string;
  productInputs?: ProductionInputNeed[];
}) {
  const [clock, setClock] = useState(data.server_time);
  const [packagingId, setPackagingId] = useState("");
  const [producedQuantity, setProducedQuantity] = useState("");
  const packaging = products.find(
    (product) =>
      product.id ===
      (packagingId || (products.length === 1 ? products[0].id : "")),
  );
  const productionDate = businessDate(new Date(clock));
  const shelfLifeMonths = packaging
    ? resolvedShelfLifeMonths(packaging.shelfLifeMonths)
    : null;
  const automaticExpiry =
    packaging && shelfLifeMonths
      ? suggestedFrozenExpiry(productionDate, shelfLifeMonths)
      : null;
  const producedCount = Number(producedQuantity);
  const missingInputs =
    packaging != null &&
    Number.isFinite(producedCount) &&
    producedCount > 0 &&
    plannedInputConsumption(
      recipeForProduction(productInputs, packaging.productId, packaging.id),
      producedCount,
    ).some((item) => item.needed > item.available);
  const [message, setMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState<Dragged | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [dialogMove, setDialogMove] = useState<PendingMove | null>(() => {
    if (!requestedOrder) return null;
    const card = data.cards.find(
      (entry) =>
        entry.production_id === requestedOrder &&
        entry.stage === 4 &&
        entry.can_move,
    );
    const target = data.columns.find(
      (column) => column.stage === 5 && column.is_default,
    );
    return card && target ? { card, target, requestId: null } : null;
  });
  const [columnEditor, setColumnEditor] = useState<{
    column?: ProductionColumn;
  } | null>(null);
  const [photoIds, setPhotoIds] = useState<string[]>([]);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [preparedWeight, setPreparedWeight] = useState("");
  const [busy, startTransition] = useTransition();
  const inFlight = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLDialogElement>(null);
  const columns = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (dialogMove && !dialog.current?.open) dialog.current?.showModal();
  }, [dialogMove]);

  useEffect(() => {
    if (columnEditor && !editor.current?.open) editor.current?.showModal();
  }, [columnEditor]);

  function closeDialog() {
    dialog.current?.close();
    editor.current?.close();
    setDialogMove(null);
    setPackagingId("");
    setProducedQuantity("");
    setColumnEditor(null);
    setMessage(null);
    setPhotoIds([]);
    setPhotoUploading(false);
    setPreparedWeight("");
  }

  function run(
    save: () => Promise<{ error: string | null }>,
    onSuccess: () => void,
  ) {
    if (inFlight.current) return;
    inFlight.current = true;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await save();
        if (result.error) setMessage(result.error);
        else onSuccess();
      } catch {
        setMessage(
          "Não foi possível confirmar a alteração. Atualize o quadro e confira.",
        );
      } finally {
        inFlight.current = false;
      }
    });
  }

  function submit(move: PendingMove, form?: FormData) {
    if (inFlight.current) return;
    const requestId = move.requestId ?? crypto.randomUUID();
    if (!move.requestId) setDialogMove({ ...move, requestId });
    run(
      () =>
        moveProductionCard(
          {
            requestId,
            cardId: move.card.id,
            fromColumn: move.card.column_id,
            toColumn: move.target.id,
            expectedQuantity: form?.has("prepared_weight_kg")
              ? null
              : form?.has("move_quantity")
                ? Number(String(form.get("move_quantity")).replace(",", "."))
                : null,
          },
          form,
        ),
      () => {
        closeDialog();
        setMessage(`Lote movimentado para ${move.target.title}.`);
        columns.current
          ?.querySelector(`[data-column="${move.target.id}"]`)
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
      },
    );
  }

  function choose(card: ProductionCard, target: ProductionColumn) {
    if (busy || !canMove(card, target, today)) return;
    const move = { card, target, requestId: crypto.randomUUID() };
    if (target.stage > card.stage) {
      setMessage(null);
      setDialogMove(move);
    } else {
      submit(move);
    }
  }

  function reorder(column: ProductionColumn, target: ProductionColumn) {
    if (column.id === target.id || column.stage === 1 || target.stage === 1)
      return;
    run(
      () =>
        saveProductionColumn({
          action: "move",
          id: column.id,
          target: target.id,
        }),
      () => {
        setMessage("Ordem das colunas atualizada.");
        columns.current
          ?.querySelector(`[data-column="${column.id}"]`)
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
      },
    );
  }

  function endDrag() {
    setDragging(null);
    setHighlight(null);
  }

  return (
    <section aria-label="Quadro da esteira de produção" aria-busy={busy}>
      <div className={styles.toolbar}>
        <button
          className="btn btn-secondary"
          type="button"
          disabled={busy}
          onClick={() => {
            setMessage(null);
            setColumnEditor({});
          }}
        >
          ＋ Adicionar coluna
        </button>
        <p className={styles.feedback} role="status">
          {busy ? "Salvando…" : !dialogMove && !columnEditor && message}
        </p>
      </div>
      <div
        className={styles.board}
        ref={columns}
        onScroll={(event) =>
          event.currentTarget
            .querySelector<HTMLElement>("[popover]:popover-open")
            ?.hidePopover()
        }
      >
        {data.columns.map((column, index) => {
          const { id, stage, title } = column;
          const pinned = stage === 1;
          const menuId = `column-options-${id}`;
          const cards = data.cards.filter((card) => card.column_id === id);
          const stat = data.stats.find((entry) => entry.column_id === id);
          return (
            <section
              className={styles.column}
              key={id}
              data-column={id}
              data-stage={stage}
              data-drop={highlight === id || undefined}
              aria-labelledby={`stock-column-${id}`}
              onDragOver={(event) => {
                if (busy || !dragging) return;
                if (
                  "card" in dragging
                    ? !canMove(dragging.card, column, today)
                    : pinned || dragging.column.id === id
                )
                  return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setHighlight(id);
              }}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                )
                  return;
                setHighlight(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const draggedId = event.dataTransfer.getData("text/plain");
                if (
                  dragging &&
                  "card" in dragging &&
                  dragging.card.id === draggedId
                ) {
                  choose(dragging.card, column);
                } else if (
                  dragging &&
                  "column" in dragging &&
                  dragging.column.id === draggedId
                ) {
                  reorder(dragging.column, column);
                }
                endDrag();
              }}
            >
              <header className={styles.columnHeader}>
                <div className={styles.columnHeading}>
                  <h2
                    id={`stock-column-${id}`}
                    draggable={!busy && !pinned}
                    onDragStart={(event) => {
                      const menu = document.getElementById(menuId);
                      if (menu?.matches(":popover-open")) menu.hidePopover();
                      event.dataTransfer.setData("text/plain", id);
                      event.dataTransfer.effectAllowed = "move";
                      setDragging({ column });
                    }}
                    onDragEnd={endDrag}
                  >
                    {title}
                  </h2>
                  <span
                    className={styles.count}
                    aria-label={`${cards.length} ${cards.length === 1 ? "lote" : "lotes"}`}
                  >
                    {cards.length}
                  </span>
                  {!pinned && (
                    <>
                      <button
                        className={styles.columnOptions}
                        type="button"
                        disabled={busy}
                        aria-label={`Opções da coluna ${title}`}
                        title="Opções da coluna"
                        popoverTarget={menuId}
                        onClick={(event) =>
                          positionColumnMenu(event.currentTarget, menuId)
                        }
                      >
                        <Icon name="more" size={20} />
                      </button>
                      <div
                        className={styles.columnMenu}
                        id={menuId}
                        popover="auto"
                        onToggle={(event) => {
                          if (event.newState === "open")
                            event.currentTarget
                              .querySelector("button")
                              ?.focus({ preventScroll: true });
                        }}
                      >
                        <button
                          type="button"
                          popoverTarget={menuId}
                          popoverTargetAction="hide"
                          onClick={() => {
                            setMessage(null);
                            setColumnEditor({ column });
                          }}
                        >
                          Editar título
                        </button>
                        <button
                          type="button"
                          disabled={index <= 1}
                          popoverTarget={menuId}
                          popoverTargetAction="hide"
                          onClick={() =>
                            reorder(column, data.columns[index - 1])
                          }
                        >
                          Mover para a esquerda
                        </button>
                        <button
                          type="button"
                          disabled={index === data.columns.length - 1}
                          popoverTarget={menuId}
                          popoverTargetAction="hide"
                          onClick={() =>
                            reorder(column, data.columns[index + 1])
                          }
                        >
                          Mover para a direita
                        </button>
                      </div>
                    </>
                  )}
                </div>
                {title !== stockStages[stage] && <p>{stockStages[stage]}</p>}
                <p
                  title={
                    stat
                      ? `${stat.samples} ${stat.samples === 1 ? "passagem concluída" : "passagens concluídas"}`
                      : undefined
                  }
                >
                  {stat
                    ? `Tempo médio de ${stockStageDuration(stat.average_seconds)}`
                    : "Sem média registrada"}
                </p>
              </header>
              {cards.length ? (
                <ul className={styles.cards}>
                  {cards.map((card) => {
                    const targets = data.columns.filter((target) =>
                      canMove(card, target, today),
                    );
                    const next = targets.find(
                      (target) =>
                        target.is_default && target.stage === card.stage + 1,
                    );
                    const canDrag = targets.length > 0;
                    const expired = card.expires_on && card.expires_on < today;
                    return (
                      <li
                        key={card.id}
                        className={styles.card}
                        draggable={canDrag && !busy}
                        onDragStart={(event) => {
                          if (busy || !canDrag) {
                            event.preventDefault();
                            return;
                          }
                          event.dataTransfer.setData("text/plain", card.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDragging({ card });
                        }}
                        onDragEnd={endDrag}
                      >
                        <div className={styles.cardTop}>
                          <Link href={`/dashboard/lotes/${card.detail_lot_id}`}>
                            <strong>{card.product_name}</strong>
                            <span>{card.code}</span>
                          </Link>
                          {canDrag && (
                            <span className={styles.grip} aria-hidden="true">
                              ⠿
                            </span>
                          )}
                        </div>
                        <div className={styles.cardInfo}>
                          <strong>{quantity(card.quantity, card.unit)}</strong>
                          {card.location_name && (
                            <span>{card.location_name}</span>
                          )}
                          {expired ? (
                            <span className="badge badge-danger">Vencido</span>
                          ) : card.expires_on ? (
                            <span>Validade {shortDate(card.expires_on)}</span>
                          ) : null}
                        </div>
                        <div className={styles.cardFooter}>
                          <span>
                            Há{" "}
                            {stockStageDuration(
                              (clock - Date.parse(card.entered_at)) / 1000,
                            )}
                          </span>
                          <Link
                            className="text-link"
                            href={`/dashboard/lotes/${card.detail_lot_id}#historico-do-quadro`}
                            aria-label={`Histórico de ${card.code}`}
                          >
                            <Icon name="history" size={17} />
                            Histórico
                          </Link>
                        </div>
                        {next && card.stage !== 5 && (
                          <button
                            className="btn btn-secondary"
                            type="button"
                            disabled={busy}
                            onClick={() => choose(card, next)}
                          >
                            {nextLabels[stage as keyof typeof nextLabels]}
                          </button>
                        )}
                        {targets.length > 0 && (
                          <select
                            className={styles.moveSelect}
                            aria-label={`Mover lote ${card.code} para outra coluna`}
                            disabled={busy}
                            value=""
                            onChange={(event) => {
                              const target = targets.find(
                                (item) => item.id === event.target.value,
                              );
                              if (target) choose(card, target);
                            }}
                          >
                            <option value="" disabled>
                              Mover para…
                            </option>
                            {targets.map((target) => (
                              <option value={target.id} key={target.id}>
                                {target.title}
                              </option>
                            ))}
                          </select>
                        )}
                        {stage === 4 &&
                          !card.can_move &&
                          card.production_id && (
                            <Link
                              className="text-link text-sm"
                              href={`/dashboard/producao/${card.production_id}`}
                            >
                              Ver ordem com procedimento
                            </Link>
                          )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.empty}>Nenhum lote nesta coluna</p>
              )}
            </section>
          );
        })}
      </div>
      {columnEditor && (
        <dialog
          className={styles.dialog}
          ref={editor}
          aria-labelledby="production-column-heading"
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) closeDialog();
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const title = String(form.get("title") ?? "");
              const column = columnEditor.column;
              const stage = customizableProductionStages.find(
                (value) => value === Number(form.get("stage")),
              );
              const input = column
                ? { action: "rename" as const, id: column.id, title }
                : stage && { action: "add" as const, title, stage };
              if (!input) return;
              run(
                () => saveProductionColumn(input),
                () => {
                  closeDialog();
                  setMessage(
                    column ? "Título da coluna salvo." : "Coluna adicionada.",
                  );
                },
              );
            }}
          >
            <h2 id="production-column-heading">
              {columnEditor.column ? "Editar coluna" : "Adicionar coluna"}
            </h2>
            <div className="field">
              <label htmlFor="board-title">Título</label>
              <input
                id="board-title"
                name="title"
                maxLength={60}
                required
                defaultValue={columnEditor.column?.title}
              />
            </div>
            {columnEditor.column ? (
              <p className="muted">
                Etapa de produção · {stockStages[columnEditor.column.stage]}
              </p>
            ) : (
              <div className="field">
                <label htmlFor="board-stage">Etapa de produção</label>
                <select id="board-stage" name="stage" required defaultValue="2">
                  {customizableProductionStages.map((stage) => (
                    <option value={stage} key={stage}>
                      {stockStages[stage]}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {message && (
              <p className="notice" role="alert">
                {message}
              </p>
            )}
            <footer>
              <button
                className="btn btn-secondary"
                type="button"
                disabled={busy}
                onClick={closeDialog}
              >
                Cancelar
              </button>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                Salvar coluna
              </button>
            </footer>
          </form>
        </dialog>
      )}
      {dialogMove && (
        <dialog
          className={styles.dialog}
          ref={dialog}
          aria-labelledby="stock-move-heading"
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) closeDialog();
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit(dialogMove, new FormData(event.currentTarget));
            }}
          >
            <header>
              <h2 id="stock-move-heading">
                {dialogMove.target.stage === 5
                  ? "Registrar polpa pronta"
                  : dialogMove.target.stage === 4
                    ? "Iniciar produção"
                    : dialogMove.card.stage === 2 &&
                        dialogMove.target.stage === 3
                      ? "Concluir preparo"
                      : `Enviar para ${dialogMove.target.title}`}
              </h2>
              <p className="muted">
                {dialogMove.card.product_name} · {dialogMove.card.code}
              </p>
            </header>
            {dialogMove.card.stage === 2 && dialogMove.target.stage === 3 ? (
              <PreparationCompletionFields
                card={dialogMove.card}
                requestId={dialogMove.requestId ?? ""}
                photoIds={photoIds}
                photoUploading={photoUploading}
                preparedWeight={preparedWeight}
                busy={busy}
                onPhotoChange={(ids, uploading) => {
                  setPhotoIds(ids);
                  setPhotoUploading(uploading);
                }}
                onWeightChange={setPreparedWeight}
              />
            ) : dialogMove.target.stage <= 4 ? (
              <div className="field">
                <label htmlFor="board-move-quantity">
                  Quantidade a enviar ({dialogMove.card.unit})
                </label>
                <input
                  id="board-move-quantity"
                  name="move_quantity"
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9]+([,.][0-9]{1,3})?"
                  required
                  defaultValue={dialogMove.card.quantity}
                  aria-describedby="board-move-available"
                />
                <p id="board-move-available" className="muted text-sm">
                  Disponível:{" "}
                  {quantity(dialogMove.card.quantity, dialogMove.card.unit)}.
                  Para enviar tudo, mantenha esse valor.
                </p>
              </div>
            ) : (
              <fieldset disabled={busy}>
                {!categoryHasPackaging ? (
                  <div className="notice grid gap-2">
                    <p>
                      Cadastre a embalagem e o peso por pacote da categoria
                      Polpas prontas.
                    </p>
                    <Link
                      className="text-link"
                      href={`${stockPackagingNavigationLink.href}?novo=1&ordem=${dialogMove.card.production_id}`}
                      onClick={closeDialog}
                    >
                      Cadastrar embalagem da categoria
                    </Link>
                  </div>
                ) : productsWithoutPackaging.length > 0 ? (
                  <div className="notice grid gap-2">
                    <p>
                      Cadastre a embalagem e o peso por pacote das polpas
                      abaixo.
                    </p>
                    {productsWithoutPackaging.map(({ id, name }) => (
                      <Link
                        key={id}
                        className="text-link"
                        href={`${stockPackagingNavigationLink.href}?novo=1&produto=${id}&ordem=${dialogMove.card.production_id}`}
                        onClick={closeDialog}
                      >
                        {`Cadastrar embalagem de ${name}`}
                      </Link>
                    ))}
                  </div>
                ) : !products.length ? (
                  <p className="notice">
                    Cadastre uma polpa pronta para registrar o lote.{" "}
                    <Link
                      className="text-link"
                      href={`${stockItemsNavigationLink.href}?novo=1&ordem=${dialogMove.card.production_id}`}
                      onClick={closeDialog}
                    >
                      Cadastrar polpa
                    </Link>
                  </p>
                ) : null}
                {!freezers.length && (
                  <p className="notice">
                    O estoque congelado precisa de um freezer ativo.{" "}
                    <Link
                      className="text-link"
                      href={`/dashboard/cadastros/locais?novo=1&ordem=${dialogMove.card.production_id}`}
                      onClick={closeDialog}
                    >
                      Cadastrar local
                    </Link>
                  </p>
                )}
                <div className="field">
                  <label htmlFor="board-variant_id">
                    Polpa pronta e embalagem
                  </label>
                  <select
                    id="board-variant_id"
                    name="variant_id"
                    required
                    disabled={products.length === 0}
                    value={packaging?.id ?? ""}
                    onChange={(event) => setPackagingId(event.target.value)}
                  >
                    <option value="" disabled>
                      {products.length
                        ? "Selecione"
                        : "Nenhuma opção disponível"}
                    </option>
                    {products.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                {packaging && !packaging.unitWeightKg && (
                  <p className="notice">
                    Cadastre o peso por pacote desta embalagem.{" "}
                    <Link
                      className="text-link"
                      href={`/dashboard/cadastros/apresentacoes?editar=${packaging.id}&ordem=${dialogMove.card.production_id}`}
                      onClick={closeDialog}
                    >
                      Editar embalagem
                    </Link>
                  </p>
                )}
                <div className={styles.fields}>
                  <div className="field">
                    <label htmlFor="board-quantity">Pacotes produzidos</label>
                    <input
                      id="board-quantity"
                      name="quantity"
                      inputMode="numeric"
                      pattern="[0-9]*[1-9][0-9]*"
                      maxLength={9}
                      required
                      value={producedQuantity}
                      onChange={(event) =>
                        setProducedQuantity(event.target.value)
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="board-location_id">Freezer</label>
                    <select
                      id="board-location_id"
                      name="location_id"
                      required
                      disabled={freezers.length === 0}
                      defaultValue={freezers.length === 1 ? freezers[0].id : ""}
                    >
                      <option value="" disabled>
                        {freezers.length
                          ? "Selecione"
                          : "Nenhum freezer disponível"}
                      </option>
                      {freezers.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="board-expires_on">Validade</label>
                  <input
                    key={`${packaging?.productId ?? "choose-packaging"}-${shelfLifeMonths ?? "none"}`}
                    id="board-expires_on"
                    name="expires_on"
                    type="date"
                    min={productionDate}
                    defaultValue={automaticExpiry ?? ""}
                    required
                    disabled={!packaging}
                    aria-describedby={
                      packaging ? "board-expiry-hint" : undefined
                    }
                  />
                  {packaging && shelfLifeMonths && (
                    <p id="board-expiry-hint">
                      Sugestão de {formatShelfLifeMonths(shelfLifeMonths)} a
                      partir de hoje.{" "}
                      <Link
                        className="text-link"
                        href={`${stockItemsNavigationLink.href}?editar=${packaging.productId}&ordem=${dialogMove.card.production_id}`}
                        onClick={closeDialog}
                      >
                        Alterar o prazo de validade
                      </Link>
                    </p>
                  )}
                </div>
                {packaging && (
                  <ProductionInputsPreview
                    recipes={recipeForProduction(
                      productInputs,
                      packaging.productId,
                      packaging.id,
                    )}
                    quantity={Number(producedQuantity)}
                  />
                )}
                <details>
                  <summary>Adicionar observação</summary>
                  <div className="field mt-2">
                    <label className="sr-only" htmlFor="board-notes">
                      Observação
                    </label>
                    <textarea
                      id="board-notes"
                      name="notes"
                      rows={2}
                      maxLength={1000}
                      placeholder="Descreva brevemente."
                    />
                  </div>
                </details>
              </fieldset>
            )}
            {message && (
              <p className="notice" role="alert">
                {message}
              </p>
            )}
            <footer>
              <button
                className="btn btn-secondary"
                type="button"
                disabled={busy}
                onClick={closeDialog}
              >
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={
                  busy ||
                  photoUploading ||
                  (dialogMove.card.stage === 2 &&
                    dialogMove.target.stage === 3 &&
                    (photoIds.length < 1 || !preparedWeight.trim())) ||
                  (dialogMove.target.stage === 5 &&
                    (!packaging?.unitWeightKg ||
                      !freezers.length ||
                      missingInputs))
                }
              >
                {busy
                  ? "Salvando…"
                  : dialogMove.target.stage === 5
                    ? "Registrar no freezer"
                    : dialogMove.target.stage === 4
                      ? "Iniciar produção"
                      : dialogMove.card.stage === 2 &&
                          dialogMove.target.stage === 3
                        ? "Confirmar envio"
                        : "Confirmar envio"}
              </button>
            </footer>
          </form>
        </dialog>
      )}
    </section>
  );
}

function ProductionInputsPreview({
  recipes,
  quantity,
}: {
  recipes: ProductionInputNeed[];
  quantity: number;
}) {
  if (!recipes.length) return null;
  const planned = plannedInputConsumption(
    recipes,
    Number.isFinite(quantity) && quantity > 0 ? quantity : 0,
  );
  const missing = planned.some(
    (item) => quantity > 0 && item.needed > item.available,
  );
  return (
    <div className={missing ? "notice grid gap-2" : "grid gap-2"}>
      <p>
        <strong>Insumos que serão baixados</strong>
      </p>
      <ul className="bom-preview">
        {planned.map((item) => (
          <li key={item.inputVariantId}>
            {item.inputName}:{" "}
            {quantity > 0
              ? quantityInWordsSafe(item.needed, item.unit)
              : `${item.quantityPerUnit} por unidade`}
            {" · "}
            disponível {quantityInWordsSafe(item.available, item.unit)}
          </li>
        ))}
      </ul>
      {missing && (
        <p>
          O estoque atual não cobre a ficha técnica desta quantidade. Ajuste a
          produção ou receba os insumos antes de registrar.
        </p>
      )}
    </div>
  );
}

function quantityInWordsSafe(value: number, unit: string | null) {
  return quantity(value, unit ?? undefined);
}

function PreparationCompletionFields({
  card,
  requestId,
  photoIds,
  photoUploading,
  preparedWeight,
  busy,
  onPhotoChange,
  onWeightChange,
}: {
  card: ProductionCard;
  requestId: string;
  photoIds: string[];
  photoUploading: boolean;
  preparedWeight: string;
  busy: boolean;
  onPhotoChange: (photoIds: string[], uploading: boolean) => void;
  onWeightChange: (value: string) => void;
}) {
  const parsed = Number(preparedWeight.replace(",", "."));
  const summary = estimatePreparationWaste(
    card.input_weight_kg,
    Number.isFinite(parsed) && parsed > 0 ? parsed : null,
  );
  return (
    <>
      <div className="notice grid gap-1">
        <strong>Lote a concluir</strong>
        <p>
          {card.product_name} · {card.code}
        </p>
        <p>
          Quantidade: {quantity(card.quantity, card.unit)}. O preparo envia tudo
          para Aguardando produção.
        </p>
        <p>
          Peso de entrada:{" "}
          {card.input_weight_kg === null
            ? "não informado no recebimento"
            : quantity(card.input_weight_kg, "kg")}
        </p>
      </div>
      <div className="field">
        <label htmlFor="board-prepared-weight">
          Peso pós-preparo na balança (kg)
        </label>
        <input
          id="board-prepared-weight"
          name="prepared_weight_kg"
          type="text"
          inputMode="decimal"
          required
          value={preparedWeight}
          disabled={busy}
          onChange={(event) => onWeightChange(event.target.value)}
        />
      </div>
      {summary && (
        <p className="muted text-sm">
          Entrada {quantity(summary.inputWeightKg, "kg")} · balança{" "}
          {quantity(summary.preparedWeightKg, "kg")}
          {summary.wasteWeightKg >= 0
            ? ` · descarte estimado ${quantity(summary.wasteWeightKg, "kg")}`
            : " · o peso informado passou o peso de entrada"}
          {summary.yieldPercent !== null
            ? ` · rendimento ${summary.yieldPercent}%`
            : ""}
          .
        </p>
      )}
      <input type="hidden" name="photo_ids" value={photoIds.join(",")} />
      {requestId && (
        <ReceiptPhoto
          requestId={requestId}
          photoIds={photoIds}
          uploading={photoUploading}
          onChange={onPhotoChange}
          label="Foto do preparo concluído *"
          emptyHint="Registre a foto da preparação concluída antes de enviar."
        />
      )}
    </>
  );
}
