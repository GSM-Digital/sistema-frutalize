"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  InventoryVariant,
  ProductInput,
  ProductInputDraft,
} from "@/lib/inventory/types";

type DraftRow = ProductInputDraft & { key: string };

function serialize(rows: DraftRow[]) {
  return JSON.stringify(
    rows
      .filter((row) => row.input_variant_id && row.quantity_per_unit > 0)
      .map(({ variant_id, input_variant_id, quantity_per_unit }) => ({
        variant_id,
        input_variant_id,
        quantity_per_unit,
      }))
      .sort((left, right) =>
        `${left.variant_id ?? ""}:${left.input_variant_id}`.localeCompare(
          `${right.variant_id ?? ""}:${right.input_variant_id}`,
        ),
      ),
  );
}

function variantLabel(variant: InventoryVariant) {
  return variant.is_default || variant.has_variants === false
    ? variant.product_name
    : `${variant.product_name} · ${variant.name}`;
}

export function ProductInputsFields({
  productId,
  hasVariants,
  singlePackage = false,
  variants,
  inputs,
  disabled,
  onDirty,
}: {
  productId?: string;
  hasVariants: boolean;
  singlePackage?: boolean;
  variants: InventoryVariant[];
  inputs: ProductInput[];
  disabled?: boolean;
  onDirty?: () => void;
}) {
  const headingId = useId();
  const hidden = useRef<HTMLInputElement>(null);
  const [scope, setScope] = useState("");
  const [rows, setRows] = useState<DraftRow[]>(() =>
    inputs
      .filter((item) => item.product_id === productId)
      .map((item) => ({
        key: item.id,
        variant_id: item.variant_id,
        input_variant_id: item.input_variant_id,
        quantity_per_unit: Number(item.quantity_per_unit),
      })),
  );
  const productVariants = variants.filter(
    (variant) =>
      variant.product_id === productId && variant.active && !variant.is_default,
  );
  const inputOptions = useMemo(
    () =>
      variants.filter(
        (variant) =>
          variant.active &&
          variant.product_active &&
          variant.product_id !== productId &&
          (variant.has_variants ? !variant.is_default : variant.is_default),
      ),
    [productId, variants],
  );
  const useVariantScope = hasVariants && !singlePackage;
  const visibleRows = rows.filter((row) =>
    useVariantScope
      ? (row.variant_id ?? "") === scope
      : row.variant_id === null,
  );
  useEffect(() => {
    hidden.current?.form?.dispatchEvent(new Event("input", { bubbles: true }));
    hidden.current?.form?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [rows]);

  function update(next: DraftRow[]) {
    setRows(next);
    onDirty?.();
  }

  return (
    <section className="bom-section" aria-labelledby={headingId}>
      <div>
        <h3 id={headingId}>Insumos consumidos por unidade</h3>
        <p className="muted text-sm">
          {singlePackage
            ? "Ficha técnica: o que sai do estoque para produzir 1 Pacote 100g desta polpa. A produção baixa essas quantidades automaticamente."
            : "Ficha técnica: o que sai do estoque para produzir 1 unidade deste item. A produção baixa essas quantidades automaticamente."}
        </p>
      </div>
      {useVariantScope && (
        <div className="field">
          <label htmlFor={`${headingId}-scope`}>Aplicar a</label>
          <select
            id={`${headingId}-scope`}
            value={scope}
            disabled={disabled}
            onChange={(event) => setScope(event.target.value)}
          >
            <option value="">Todos os tamanhos</option>
            {productVariants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.name}
              </option>
            ))}
          </select>
          <p>
            Use a ficha do produto para todos os tamanhos, ou escolha um tamanho
            para uma receita própria.
          </p>
        </div>
      )}
      <input
        ref={hidden}
        type="hidden"
        name="product_inputs"
        value={serialize(rows)}
      />
      {visibleRows.length ? (
        <ul className="bom-list">
          {visibleRows.map((row) => (
            <li key={row.key} className="bom-row">
              <div className="field">
                <label htmlFor={`${row.key}-input`}>Item de insumo</label>
                <select
                  id={`${row.key}-input`}
                  value={row.input_variant_id}
                  disabled={disabled}
                  onChange={(event) =>
                    update(
                      rows.map((item) =>
                        item.key === row.key
                          ? { ...item, input_variant_id: event.target.value }
                          : item,
                      ),
                    )
                  }
                >
                  <option value="">Selecione</option>
                  {inputOptions.map((variant) => (
                    <option key={variant.id} value={variant.id}>
                      {variantLabel(variant)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${row.key}-qty`}>
                  Quantidade por 1 unidade
                </label>
                <input
                  id={`${row.key}-qty`}
                  inputMode="decimal"
                  value={
                    row.quantity_per_unit
                      ? String(row.quantity_per_unit).replace(".", ",")
                      : ""
                  }
                  disabled={disabled}
                  onChange={(event) => {
                    const raw = event.target.value.replace(",", ".");
                    const quantity = raw === "" ? 0 : Number(raw);
                    update(
                      rows.map((item) =>
                        item.key === row.key
                          ? {
                              ...item,
                              quantity_per_unit: Number.isFinite(quantity)
                                ? quantity
                                : 0,
                            }
                          : item,
                      ),
                    );
                  }}
                />
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={disabled}
                onClick={() =>
                  update(rows.filter((item) => item.key !== row.key))
                }
              >
                Remover
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted text-sm">
          Nenhum insumo nesta ficha. A produção deste item segue sem baixa
          automática de embalagens ou materiais.
        </p>
      )}
      <button
        type="button"
        className="btn btn-secondary"
        disabled={disabled}
        onClick={() =>
          update([
            ...rows,
            {
              key: crypto.randomUUID(),
              variant_id: useVariantScope && scope ? scope : null,
              input_variant_id: "",
              quantity_per_unit: 1,
            },
          ])
        }
      >
        ＋ Adicionar insumo
      </button>
    </section>
  );
}
