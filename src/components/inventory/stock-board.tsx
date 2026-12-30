"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { moveProductionCard } from "@/app/dashboard/esteira/actions";
import { Icon } from "@/components/inventory/icon";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { ReceiptPhoto } from "@/components/inventory/receipt-photo";
import {
  SealerStampBlock,
  SealerStampDialog,
} from "@/components/inventory/sealer-stamp-dialog";
import { quantity, shortDate } from "@/lib/inventory/format";
import { displayLotCode } from "@/lib/inventory/lot-display";
import { estimatePreparationWaste } from "@/lib/inventory/preparation-weight";
import {
  fixedProductionBoard,
  stockStageDuration,
  type ProductionCard,
  type ProductionColumn,
  type StockBoardData,
} from "@/lib/inventory/stock-board";
import {
  formatShelfLifeMonths,
  resolvedShelfLifeMonths,
  suggestedFrozenExpiry,
} from "@/lib/inventory/shelf-life";
import { matchingFinishedPulpPackaging } from "@/lib/inventory/finished-pulp";
import { recipeForProduction } from "@/lib/inventory/product-inputs";
import {
  plannedPackagingConsumption,
  suggestedBundleQuantity,
} from "@/lib/inventory/packaging-consumption";
import type { ProductionInputNeed } from "@/lib/inventory/types";
import {
  showSealerStampOnBoardCard,
  stampFromCard,
  type SealerStamp,
} from "@/lib/inventory/sealer-stamp";
import { businessDate } from "@/lib/inventory/validation";
import {
  stockPackagingNavigationLink,
  stockProductsNavigationLink,
} from "@/lib/navigation";
import styles from "./stock-board.module.css";

type Choice = { id: string; name: string };
type PulpPackaging = Choice & {
  productId: string;
  productName: string;
  variantName: string;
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

type Dragged = { card: ProductionCard };

function canMove(
  card: ProductionCard,
  target: ProductionColumn,
  today: string,
) {
  const stage = target.stage;
  if (target.id === card.column_id || stage === card.stage) return false;
  if (!card.can_move || Math.abs(stage - card.stage) !== 1) return false;
  if (stage < card.stage) return card.can_return;
  return card.stage === 4 || !card.expires_on || card.expires_on >= today;
}

export function StockBoard({
  data: snapshot,
  today,
  products,
  productsWithoutPackaging,
  freezers,
  requestedOrder,
  productInputs = [],
}: {
  data: StockBoardData;
  today: string;
  products: PulpPackaging[];
  productsWithoutPackaging: (Choice & { has_variants: boolean })[];
  freezers: Choice[];
  requestedOrder?: string;
  productInputs?: ProductionInputNeed[];
}) {
  const data = fixedProductionBoard(snapshot);
  const [clock, setClock] = useState(data.server_time);
  const [packagingId, setPackagingId] = useState("");
  const [producedQuantity, setProducedQuantity] = useState("");
  const [discardedPackaging, setDiscardedPackaging] = useState("0");
  const [bundleQuantity, setBundleQuantity] = useState("0");
  const [bundleTouched, setBundleTouched] = useState(false);
  const [discardedBundles, setDiscardedBundles] = useState("0");
  const [message, setMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState<Dragged | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [sealerStamp, setSealerStamp] = useState<{
    stamp: SealerStamp;
    requireRead: boolean;
  } | null>(null);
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
  const matchedPackaging =
    dialogMove?.target.stage === 5
      ? matchingFinishedPulpPackaging(dialogMove.card.product_name, products)
      : undefined;
  const packaging = products.find(
    (product) =>
      product.id ===
      (packagingId ||
        matchedPackaging?.id ||
        (products.length === 1 ? products[0].id : "")),
  );
  const productionDate = businessDate(new Date(clock));
  const shelfLifeMonths = packaging
    ? resolvedShelfLifeMonths(packaging.shelfLifeMonths)
    : null;
  const automaticExpiry =
    dialogMove?.card.expires_on ??
    (packaging && shelfLifeMonths
      ? suggestedFrozenExpiry(
          dialogMove?.card.manufactured_on ?? productionDate,
          shelfLifeMonths,
        )
      : null);
  const producedCount = Number(producedQuantity);
  const discardedCount = Number(discardedPackaging);
  const bundleCount = Number(bundleQuantity);
  const discardedBundleCount = Number(discardedBundles);
  const recipe = packaging
    ? recipeForProduction(productInputs, packaging.productId, packaging.id)
    : [];
  const missingInputs =
    packaging != null &&
    Number.isFinite(producedCount) &&
    producedCount > 0 &&
    plannedPackagingConsumption({
      producedUnits: producedCount,
      discardedPackaging: Number.isFinite(discardedCount) ? discardedCount : 0,
      bundleQuantity: Number.isFinite(bundleCount) ? bundleCount : 0,
      discardedBundles: Number.isFinite(discardedBundleCount)
        ? discardedBundleCount
        : 0,
      recipes: recipe,
    }).some((item) => item.needed > item.available);
  const [photoIds, setPhotoIds] = useState<string[]>([]);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [preparedWeight, setPreparedWeight] = useState("");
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
    setPackagingId("");
    setProducedQuantity("");
    setMessage(null);
    setPhotoIds([]);
    setPhotoUploading(false);
    setPreparedWeight("");
  }

  function run(
    save: () => Promise<{ error: string | null; stamp?: SealerStamp | null }>,
    onSuccess: (stamp: SealerStamp | null) => void,
  ) {
    if (inFlight.current) return;
    inFlight.current = true;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await save();
        if (result.error) setMessage(result.error);
        else onSuccess(result.stamp ?? null);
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
      (stamp) => {
        closeDialog();
        if (stamp && move.card.stage === 3 && move.target.stage === 4) {
          setSealerStamp({ stamp, requireRead: true });
        } else {
          setMessage(`Lote movimentado para ${move.target.title}.`);
        }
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

  function endDrag() {
    setDragging(null);
    setHighlight(null);
  }

  return (
    <section
      aria-label="Quadro da esteira de produção"
      aria-busy={busy}
      data-tour="production-board"
    >
      {(busy || (!dialogMove && message)) && (
        <p className={styles.feedback} role="status">
          {busy ? "Salvando…" : message}
        </p>
      )}
      <div className={styles.board} ref={columns}>
        {data.columns.map((column) => {
          const { id, stage, title } = column;
          const cards = data.cards.filter((card) => card.stage === stage);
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
                if (!canMove(dragging.card, column, today)) return;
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
                if (dragging && dragging.card.id === draggedId) {
                  choose(dragging.card, column);
                }
                endDrag();
              }}
            >
              <header className={styles.columnHeader}>
                <div className={styles.columnHeading}>
                  <h2 id={`stock-column-${id}`}>{title}</h2>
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
                    const targets = data.columns.filter((target) =>
                      canMove(card, target, today),
                    );
                    const next = targets.find(
                      (target) =>
                        target.is_default && target.stage === card.stage + 1,
                    );
                    const canDrag = targets.length > 0;
                    const expired = card.expires_on && card.expires_on < today;
                    const stamp = stampFromCard(card);
                    return (
                      <li
                        key={card.id}
                        className={styles.card}
                        draggable={canDrag && !busy}
                        onDragStart={(event) => {
                          if (
                            busy ||
                            !canDrag ||
                            (event.target instanceof Element &&
                              event.target.closest("[data-sealer-stamp]"))
                          ) {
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
                            {displayLotCode(card.sealer_lot_code) && (
                              <span>
                                {displayLotCode(card.sealer_lot_code)}
                              </span>
                            )}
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
                          ) : card.expires_on && card.stage < 4 ? (
                            <span>Validade {shortDate(card.expires_on)}</span>
                          ) : null}
                        </div>
                        {stamp && showSealerStampOnBoardCard(card.stage) && (
                          <SealerStampBlock
                            stamp={stamp}
                            compact
                            onOpen={() =>
                              setSealerStamp({
                                stamp,
                                requireRead: false,
                              })
                            }
                          />
                        )}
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
                            aria-label={`Histórico de ${displayLotCode(card.sealer_lot_code) ?? card.product_name}`}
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
      {sealerStamp && (
        <SealerStampDialog
          stamp={sealerStamp.stamp}
          requireRead={sealerStamp.requireRead}
          onClose={() => setSealerStamp(null)}
        />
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
                {dialogMove.card.product_name}
                {displayLotCode(dialogMove.card.sealer_lot_code)
                  ? ` · ${displayLotCode(dialogMove.card.sealer_lot_code)}`
                  : ""}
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
                {productsWithoutPackaging.length > 0 ? (
                  <div className="notice grid gap-2">
                    <p>
                      Estas polpas ainda não têm o Pacote 100g disponível para o
                      registro.
                    </p>
                    {productsWithoutPackaging.map(({ id, name }) => (
                      <Link
                        key={id}
                        className="text-link"
                        href={`${stockProductsNavigationLink.href}?editar=${id}&ordem=${dialogMove.card.production_id}`}
                        onClick={closeDialog}
                      >
                        {`Revisar cadastro de ${name}`}
                      </Link>
                    ))}
                  </div>
                ) : !products.length ? (
                  <p className="notice">
                    Cadastre uma polpa pronta para registrar o lote.{" "}
                    <Link
                      className="text-link"
                      href={`${stockProductsNavigationLink.href}?novo=1&ordem=${dialogMove.card.production_id}`}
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
                  <label htmlFor="board-variant_id">Polpa pronta</label>
                  <p className="muted text-sm">Pacote 100g · 0,1 kg</p>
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
                      href={`${stockPackagingNavigationLink.href}?editar=${packaging.id}&ordem=${dialogMove.card.production_id}`}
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
                      onChange={(event) => {
                        const next = event.target.value;
                        setProducedQuantity(next);
                        if (!bundleTouched)
                          setBundleQuantity(
                            String(suggestedBundleQuantity(Number(next))),
                          );
                      }}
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
                        href={`${stockProductsNavigationLink.href}?editar=${packaging.productId}&ordem=${dialogMove.card.production_id}`}
                        onClick={closeDialog}
                      >
                        Alterar o prazo de validade
                      </Link>
                    </p>
                  )}
                </div>
                <div className={styles.fields}>
                  <div className="field">
                    <label htmlFor="board-discarded-packaging">
                      Embalagens descartadas (desperdício)
                    </label>
                    <input
                      id="board-discarded-packaging"
                      name="discarded_packaging"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={9}
                      required
                      value={discardedPackaging}
                      onChange={(event) =>
                        setDiscardedPackaging(event.target.value)
                      }
                    />
                    <p className="muted text-sm">
                      Saquinhos estragados ou molhados no envase. Entram na
                      baixa junto com os pacotes produzidos.
                    </p>
                  </div>
                  <div className="field">
                    <label htmlFor="board-bundle-packaging">
                      Pacotes com 10 unidades de 100g
                    </label>
                    <input
                      id="board-bundle-packaging"
                      name="bundle_packaging_quantity"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={9}
                      required
                      value={bundleQuantity}
                      onChange={(event) => {
                        setBundleTouched(true);
                        setBundleQuantity(event.target.value);
                      }}
                    />
                    <p className="muted text-sm">
                      Sugestão: {suggestedBundleQuantity(producedCount || 0)}{" "}
                      pacote
                      {suggestedBundleQuantity(producedCount || 0) === 1
                        ? ""
                        : "s"}{" "}
                      para {producedCount || 0} unidades.
                    </p>
                  </div>
                  <div className="field">
                    <label htmlFor="board-discarded-bundles">
                      Pacotes de 10 unidades descartados
                    </label>
                    <input
                      id="board-discarded-bundles"
                      name="discarded_bundle_packaging"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={9}
                      required
                      value={discardedBundles}
                      onChange={(event) =>
                        setDiscardedBundles(event.target.value)
                      }
                    />
                  </div>
                </div>
                {packaging && (
                  <ProductionInputsPreview
                    recipes={recipe}
                    quantity={Number(producedQuantity)}
                    discardedPackaging={Number(discardedPackaging) || 0}
                    bundleQuantity={Number(bundleQuantity) || 0}
                    discardedBundles={Number(discardedBundles) || 0}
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
              <ErrorAlert
                className="notice"
                message={message}
                action="movimentar lote na esteira"
              />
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
  discardedPackaging,
  bundleQuantity,
  discardedBundles,
}: {
  recipes: ProductionInputNeed[];
  quantity: number;
  discardedPackaging: number;
  bundleQuantity: number;
  discardedBundles: number;
}) {
  if (!recipes.length) return null;
  const planned = plannedPackagingConsumption({
    producedUnits: Number.isFinite(quantity) && quantity > 0 ? quantity : 0,
    discardedPackaging,
    bundleQuantity,
    discardedBundles,
    recipes,
  });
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
            {item.discarded
              ? ` · ${item.used} usadas · ${item.discarded} descartadas`
              : ""}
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
          {card.product_name}
          {displayLotCode(card.sealer_lot_code)
            ? ` · ${displayLotCode(card.sealer_lot_code)}`
            : ""}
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
