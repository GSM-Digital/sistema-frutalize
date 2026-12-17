"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { moveStockBoard } from "@/app/dashboard/esteira/actions";
import { Icon } from "@/components/inventory/icon";
import { quantity, shortDate } from "@/lib/inventory/format";
import {
  stockStageDuration,
  stockStageOrder,
  stockStages,
  type StockBoardCard,
  type StockBoardData,
  type StockStage,
} from "@/lib/inventory/stock-board";
import { lotOperations, units } from "@/lib/inventory/types";
import styles from "./stock-board.module.css";

type Choice = { id: string; name: string };

const nextLabels = {
  1: lotOperations.preparation,
  2: "Concluir preparo",
  3: "Iniciar produção",
  4: "Registrar polpa pronta",
} as const;

type PendingMove = {
  card: StockBoardCard;
  to: StockStage;
  requestId: string;
};

function canDrop(card: StockBoardCard, to: StockStage, today: string) {
  if (!card.can_move || Math.abs(to - card.stage) !== 1) return false;
  if (to < card.stage) return Boolean(card.can_return);
  return card.stage === 4 || !card.expires_on || card.expires_on >= today;
}

function cardOptions(card: StockBoardCard, today: string) {
  const next = stockStageOrder.find(
    (stage) => stage > card.stage && canDrop(card, stage, today),
  );
  const previous = stockStageOrder.find(
    (stage) => stage < card.stage && canDrop(card, stage, today),
  );
  return { next, previous };
}

export function StockBoard({
  data,
  today,
  products,
  freezers,
}: {
  data: StockBoardData;
  today: string;
  products: Choice[];
  freezers: Choice[];
}) {
  const [clock, setClock] = useState(data.server_time);
  const [message, setMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState<StockBoardCard | null>(null);
  const [highlight, setHighlight] = useState<StockStage | null>(null);
  const [dialogMove, setDialogMove] = useState<PendingMove | null>(null);
  const [busy, startTransition] = useTransition();
  const inFlight = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const columns = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (dialogMove && !dialog.current?.open) dialog.current?.showModal();
  }, [dialogMove]);

  function closeDialog() {
    dialog.current?.close();
    setDialogMove(null);
    setMessage(null);
  }

  function submit(move: PendingMove, form?: FormData) {
    if (inFlight.current) return;
    inFlight.current = true;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await moveStockBoard(
          {
            requestId: move.requestId,
            lotId: move.card.history_lot_id,
            productionId: move.card.production_id,
            from: move.card.stage,
            to: move.to,
            expectedQuantity: move.to === 4 ? move.card.quantity : null,
          },
          form,
        );
        if (result.error) {
          setMessage(result.error);
          return;
        }
        if (dialogMove) closeDialog();
        setMessage(`Lote movimentado para ${stockStages[move.to]}.`);
        columns.current
          ?.querySelector(`[data-stage="${move.to}"]`)
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } catch {
        setMessage(
          "Não foi possível confirmar a mudança. Atualize o quadro e confira a etapa do lote.",
        );
      } finally {
        inFlight.current = false;
      }
    });
  }

  function choose(card: StockBoardCard, to: StockStage) {
    if (busy || !canDrop(card, to, today)) return;
    const move = { card, to, requestId: crypto.randomUUID() };
    setMessage(null);
    if (to === 4 || to === 5) setDialogMove(move);
    else submit(move);
  }

  return (
    <section aria-label="Quadro da esteira de produção" aria-busy={busy}>
      <p className={styles.feedback} role="status">
        {busy ? "Registrando movimentação…" : !dialogMove && message}
      </p>
      <div className={styles.board} ref={columns}>
        {stockStageOrder.map((stage) => {
          const cards = data.cards.filter((card) => card.stage === stage);
          const stat = data.stats.find((entry) => entry.stage === stage);
          return (
            <section
              className={styles.column}
              key={stage}
              data-stage={stage}
              data-drop={highlight === stage || undefined}
              aria-labelledby={`stock-stage-${stage}`}
              onDragOver={(event) => {
                if (busy || !dragging || !canDrop(dragging, stage, today))
                  return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setHighlight(stage);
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
                const id = event.dataTransfer.getData("text/plain");
                if (dragging && dragging.id === id) choose(dragging, stage);
                setDragging(null);
                setHighlight(null);
              }}
            >
              <header className={styles.columnHeader}>
                <div>
                  <h2 id={`stock-stage-${stage}`}>{stockStages[stage]}</h2>
                  <span
                    className={styles.count}
                    aria-label={`${cards.length} ${cards.length === 1 ? "lote" : "lotes"}`}
                  >
                    {cards.length}
                  </span>
                </div>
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
                    const { next, previous } = cardOptions(card, today);
                    const expired = card.expires_on && card.expires_on < today;
                    return (
                      <li
                        key={card.id}
                        className={styles.card}
                        draggable={Boolean((next || previous) && !busy)}
                        onDragStart={(event) => {
                          if (busy || (!next && !previous)) {
                            event.preventDefault();
                            return;
                          }
                          event.dataTransfer.setData("text/plain", card.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDragging(card);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setHighlight(null);
                        }}
                      >
                        <div className={styles.cardTop}>
                          <Link href={`/dashboard/lotes/${card.detail_lot_id}`}>
                            <strong>{card.product_name}</strong>
                            <span>{card.code}</span>
                          </Link>
                          {(next || previous) && (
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
                            {nextLabels[card.stage]}
                          </button>
                        )}
                        {previous && (
                          <button
                            type="button"
                            className={styles.back}
                            disabled={busy}
                            onClick={() => choose(card, previous)}
                            aria-label={`Voltar para ${stockStages[previous]}`}
                          >
                            Voltar etapa
                          </button>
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
                <p className={styles.empty}>Nenhum lote nesta etapa</p>
              )}
            </section>
          );
        })}
      </div>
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
                {dialogMove.to === 4
                  ? "Iniciar produção"
                  : "Registrar polpa pronta"}
              </h2>
              <p className="muted">
                {dialogMove.card.product_name} · {dialogMove.card.code}
              </p>
            </header>
            {dialogMove.to === 4 ? (
              <p>
                Será usado todo o saldo deste lote (
                {quantity(dialogMove.card.quantity, dialogMove.card.unit)}).
              </p>
            ) : (
              <fieldset disabled={busy}>
                {!products.length && (
                  <p className="notice">
                    Cadastre um produto na categoria Polpas prontas para
                    registrar este lote.{" "}
                    <Link
                      className="text-link"
                      href="/dashboard/cadastros/produtos?novo=1"
                    >
                      Cadastrar produto
                    </Link>
                  </p>
                )}
                {!freezers.length && (
                  <p className="notice">
                    O estoque congelado precisa de um freezer ativo.{" "}
                    <Link
                      className="text-link"
                      href="/dashboard/cadastros/locais?novo=1"
                    >
                      Cadastrar local
                    </Link>
                  </p>
                )}
                <label>
                  Polpa pronta
                  <select name="variant_id" required defaultValue="">
                    <option value="" disabled>
                      Selecione
                    </option>
                    {products.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className={styles.fields}>
                  <label>
                    Quantidade produzida
                    <input name="quantity" inputMode="decimal" required />
                  </label>
                  <label>
                    Unidade
                    <select name="unit" defaultValue="kg" required>
                      {Object.entries(units).map(([unit, label]) => (
                        <option key={unit} value={unit}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className={styles.fields}>
                  <label>
                    Validade
                    <input name="expires_on" type="date" min={today} required />
                  </label>
                  <label>
                    Freezer
                    <select name="location_id" required defaultValue="">
                      <option value="" disabled>
                        Selecione
                      </option>
                      {freezers.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  Peso líquido em kg (opcional)
                  <input name="net_weight_kg" inputMode="decimal" />
                </label>
                <label>
                  Observações (opcional)
                  <textarea
                    name="notes"
                    rows={2}
                    maxLength={1000}
                    placeholder="Descreva brevemente."
                  />
                </label>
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
                  (dialogMove.to === 5 &&
                    (!products.length || !freezers.length))
                }
              >
                {busy
                  ? "Registrando…"
                  : dialogMove.to === 4
                    ? "Confirmar início"
                    : "Registrar no freezer"}
              </button>
            </footer>
          </form>
        </dialog>
      )}
    </section>
  );
}
