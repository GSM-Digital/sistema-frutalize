"use client";

import { usePathname, useRouter } from "next/navigation";
import { CollapsibleFilters } from "@/components/collapsible-filters";
import { useEffect, useMemo, useState } from "react";
import type { InventoryLot, SearchParams } from "@/lib/inventory/types";
import {
  applyLotColumnFilters,
  emptyLotColumnFilters,
  lotBalanceFilters,
  lotBalanceOptions,
  lotColumnFiltersActive,
  lotExpiryOptions,
  lotExpiryStates,
  lotFilterQuery,
  includeSelectedOptions,
  lotItemOptions,
  lotLocationOptions,
  lotMatchesItemSearch,
  lotSorts,
  parseLotColumnFilters,
  type LotBalanceFilter,
  type LotColumnFilters,
  type LotExpiryState,
  type LotFilterOption,
  type LotSort,
} from "@/lib/inventory/lot-filters";

export type LotFilterColumn = "item" | "local" | "saldo" | "validade";

export const lotFilterMenuIds: Record<LotFilterColumn, string> = {
  item: "lot-filter-item",
  local: "lot-filter-local",
  saldo: "lot-filter-saldo",
  validade: "lot-filter-validade",
};

export function positionLotFilterMenu(trigger: HTMLElement, menuId: string) {
  const menu = document.getElementById(menuId);
  if (!menu) return;
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(320, window.innerWidth - 16);
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  const viewportHeight = document.documentElement.clientHeight;
  const spaceBelow = viewportHeight - rect.bottom;
  const openAbove = spaceBelow < 240 && rect.top > spaceBelow;
  menu.style.width = `${width}px`;
  menu.style.left = `${left}px`;
  menu.style.top = openAbove ? "auto" : `${rect.bottom + 6}px`;
  menu.style.bottom = openAbove ? `${viewportHeight - rect.top + 6}px` : "auto";
  menu.style.maxHeight = `${Math.max(180, (openAbove ? rect.top : spaceBelow) - 14)}px`;
}

function OptionList({
  name,
  options,
  selected,
  multiple,
  onToggle,
}: {
  name: string;
  options: LotFilterOption[];
  selected: string[];
  multiple?: boolean;
  onToggle: (id: string) => void;
}) {
  if (!options.length)
    return <p className="lot-filter-empty">Nenhuma opção nesta lista.</p>;
  return (
    <ul className="lot-filter-options">
      {options.map((option) => {
        const checked = selected.includes(option.id);
        return (
          <li key={option.id}>
            <label
              className={`lot-filter-option${checked ? " is-selected" : ""}`}
            >
              <input
                type={multiple ? "checkbox" : "radio"}
                name={multiple ? undefined : name}
                checked={checked}
                onChange={() => onToggle(option.id)}
              />
              <span>
                <strong>{option.label}</strong>
                {option.detail && <small>{option.detail}</small>}
              </span>
              <em>{option.count}</em>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function SortChoices({
  value,
  options,
  onChange,
}: {
  value: LotSort | "";
  options: Array<[LotSort, string]>;
  onChange: (order: LotSort | "") => void;
}) {
  return (
    <div className="lot-filter-sort" role="group" aria-label="Ordenar">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          className={value === id ? "is-active" : ""}
          aria-pressed={value === id}
          onClick={() => onChange(value === id ? "" : id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function FilterMenu({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="lot-filter-menu"
      id={id}
      popover="auto"
      role="dialog"
      aria-label={`Filtrar ${label}`}
      onToggle={(event) => {
        if (event.newState === "open")
          event.currentTarget
            .querySelector<HTMLElement>("input, button")
            ?.focus({ preventScroll: true });
      }}
    >
      {children}
    </div>
  );
}

let activeLotFilterTrigger: HTMLElement | null = null;

export function LotFilterTrigger({
  column,
  label,
  active,
  sorted,
  className = "",
}: {
  column: LotFilterColumn;
  label: string;
  active: boolean;
  sorted?: boolean;
  className?: string;
}) {
  const menuId = lotFilterMenuIds[column];
  return (
    <button
      type="button"
      className={`lot-filter-trigger${active || sorted ? " is-active" : ""}${className ? ` ${className}` : ""}`}
      aria-haspopup="dialog"
      popoverTarget={menuId}
      onClick={(event) => {
        activeLotFilterTrigger = event.currentTarget;
        positionLotFilterMenu(event.currentTarget, menuId);
      }}
    >
      {label}
      <span className="lot-filter-caret" aria-hidden="true" />
    </button>
  );
}

export function LotsColumnFilters({
  lots,
  today,
  search,
  visibleCount,
  filteredCount,
  filters: filtersProp,
  onChange,
}: {
  lots: InventoryLot[];
  today: string;
  search: SearchParams;
  visibleCount: number;
  filteredCount: number;
  filters?: LotColumnFilters;
  onChange?: (next: LotColumnFilters) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const filters = filtersProp ?? parseLotColumnFilters(search);
  const [itemSearch, setItemSearch] = useState("");
  const itemLots = useMemo(
    () =>
      applyLotColumnFilters(lots, filters, today, {
        ignore: ["items"],
      }),
    [lots, filters, today],
  );
  const locationLots = useMemo(
    () =>
      applyLotColumnFilters(lots, filters, today, {
        ignore: ["locations"],
      }),
    [lots, filters, today],
  );
  const balanceLots = useMemo(
    () =>
      applyLotColumnFilters(lots, filters, today, {
        ignore: ["balance"],
      }),
    [lots, filters, today],
  );
  const expiryLots = useMemo(
    () =>
      applyLotColumnFilters(lots, filters, today, {
        ignore: ["expiry"],
      }),
    [lots, filters, today],
  );
  const itemOptions = useMemo(() => {
    const options = lotItemOptions(itemLots);
    if (!itemSearch.trim()) return options;
    const matchingIds = new Set(
      itemLots
        .filter((lot) => lotMatchesItemSearch(lot, itemSearch))
        .map((lot) => lot.variant_id),
    );
    return options.filter((option) => matchingIds.has(option.id));
  }, [itemLots, itemSearch]);
  const itemCatalog = useMemo(() => lotItemOptions(lots), [lots]);
  const locationCatalog = useMemo(() => lotLocationOptions(lots), [lots]);
  const visibleItemOptions = includeSelectedOptions(
    itemOptions,
    filters.items,
    itemCatalog,
  );
  const locationOptions = includeSelectedOptions(
    lotLocationOptions(locationLots),
    filters.locations,
    locationCatalog,
  );
  const balanceOptions = includeSelectedOptions(
    lotBalanceOptions(balanceLots),
    filters.balance ? [filters.balance] : [],
    lotBalanceOptions(lots),
  );
  const expiryOptions = includeSelectedOptions(
    lotExpiryOptions(expiryLots, today),
    filters.expiry ? [filters.expiry] : [],
    lotExpiryOptions(lots, today),
  );
  const active = lotColumnFiltersActive(filters);
  const filtering = Boolean(
    filters.items.length ||
    filters.locations.length ||
    filters.balance ||
    filters.expiry,
  );
  const summary = filtering
    ? visibleCount === filteredCount
      ? `${filteredCount} lote${filteredCount === 1 ? "" : "s"} encontrado${filteredCount === 1 ? "" : "s"} de ${lots.length}`
      : `Exibindo ${visibleCount} de ${filteredCount} lotes encontrados · ${lots.length} no estoque`
    : filters.order
      ? `Exibindo ${visibleCount} de ${lots.length} lote${lots.length === 1 ? "" : "s"} · ${lotSorts[filters.order]}`
      : `Exibindo ${visibleCount} de ${lots.length} lote${lots.length === 1 ? "" : "s"}`;

  function commit(next: LotColumnFilters) {
    if (onChange) {
      onChange(next);
      return;
    }
    const query = lotFilterQuery(search, next, 1);
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }

  function toggleValue(key: "items" | "locations", id: string) {
    const current = filters[key];
    commit({
      ...filters,
      [key]: current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    });
  }

  useEffect(() => {
    function hideMenus() {
      for (const id of Object.values(lotFilterMenuIds)) {
        const menu = document.getElementById(id);
        if (menu?.matches(":popover-open")) menu.hidePopover();
      }
    }
    window.addEventListener("resize", hideMenus);
    document
      .querySelector(".lots-desktop-table")
      ?.addEventListener("scroll", hideMenus);
    return () => {
      window.removeEventListener("resize", hideMenus);
      document
        .querySelector(".lots-desktop-table")
        ?.removeEventListener("scroll", hideMenus);
    };
  }, []);

  useEffect(() => {
    if (!activeLotFilterTrigger) return;
    for (const id of Object.values(lotFilterMenuIds)) {
      const menu = document.getElementById(id);
      if (menu?.matches(":popover-open"))
        positionLotFilterMenu(activeLotFilterTrigger, id);
    }
  }, [search]);

  const chips = [
    ...filters.items.map((id) => ({
      key: `item-${id}`,
      label: `Item: ${itemCatalog.find((entry) => entry.id === id)?.label ?? "selecionado"}`,
      clear: () =>
        commit({
          ...filters,
          items: filters.items.filter((value) => value !== id),
        }),
    })),
    ...filters.locations.map((id) => ({
      key: `local-${id}`,
      label: `Local: ${locationCatalog.find((entry) => entry.id === id)?.label ?? "selecionado"}`,
      clear: () =>
        commit({
          ...filters,
          locations: filters.locations.filter((value) => value !== id),
        }),
    })),
    filters.balance
      ? {
          key: "saldo",
          label: `Saldo: ${
            lotBalanceOptions(lots).find(
              (option) => option.id === filters.balance,
            )?.label ?? lotBalanceFilters[filters.balance]
          }`,
          clear: () => commit({ ...filters, balance: "" }),
        }
      : null,
    filters.expiry
      ? {
          key: "estado",
          label: `Validade: ${lotExpiryStates[filters.expiry]}`,
          clear: () => commit({ ...filters, expiry: "" }),
        }
      : null,
    filters.order
      ? {
          key: "ordem",
          label: lotSorts[filters.order],
          clear: () => commit({ ...filters, order: "" }),
        }
      : null,
  ].filter((chip) => chip !== null);

  return (
    <CollapsibleFilters
      className="lot-column-filters"
      activeCount={
        filters.items.length +
        filters.locations.length +
        (filters.balance ? 1 : 0) +
        (filters.expiry ? 1 : 0) +
        (filters.order ? 1 : 0)
      }
    >
      <div className="lot-filters">
        <div
          className="lot-filter-toolbar"
          aria-label="Filtrar colunas do estoque"
        >
          <LotFilterTrigger
            column="item"
            label="Item / lote"
            active={filters.items.length > 0}
            sorted={filters.order.startsWith("item")}
          />
          <LotFilterTrigger
            column="local"
            label="Local"
            active={filters.locations.length > 0}
          />
          <LotFilterTrigger
            column="saldo"
            label="Saldo"
            active={Boolean(filters.balance)}
            sorted={filters.order.startsWith("saldo")}
          />
          <LotFilterTrigger
            column="validade"
            label="Validade"
            active={Boolean(filters.expiry)}
            sorted={filters.order.startsWith("validade")}
          />
        </div>
        <FilterMenu id={lotFilterMenuIds.item} label="Item / lote">
          <label className="lot-filter-search">
            <span className="sr-only">Buscar item ou código do lote</span>
            <input
              type="search"
              value={itemSearch}
              onChange={(event) => setItemSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  document.getElementById(lotFilterMenuIds.item)?.hidePopover();
                }
              }}
              placeholder="Nome, SKU ou lote…"
            />
          </label>
          <SortChoices
            value={filters.order}
            options={[
              ["item-asc", "A–Z"],
              ["item-desc", "Z–A"],
            ]}
            onChange={(order) => commit({ ...filters, order })}
          />
          <OptionList
            name="lot-item"
            options={visibleItemOptions}
            selected={filters.items}
            multiple
            onToggle={(id) => toggleValue("items", id)}
          />
        </FilterMenu>
        <FilterMenu id={lotFilterMenuIds.local} label="Local">
          <OptionList
            name="lot-location"
            options={locationOptions}
            selected={filters.locations}
            multiple
            onToggle={(id) => toggleValue("locations", id)}
          />
        </FilterMenu>
        <FilterMenu id={lotFilterMenuIds.saldo} label="Saldo">
          <SortChoices
            value={filters.order}
            options={[
              ["saldo-desc", "Maior saldo"],
              ["saldo-asc", "Menor saldo"],
            ]}
            onChange={(order) => commit({ ...filters, order })}
          />
          <OptionList
            name="lot-balance"
            options={balanceOptions}
            selected={filters.balance ? [filters.balance] : []}
            onToggle={(id) =>
              commit({
                ...filters,
                balance: filters.balance === id ? "" : (id as LotBalanceFilter),
              })
            }
          />
        </FilterMenu>
        <FilterMenu id={lotFilterMenuIds.validade} label="Validade">
          <SortChoices
            value={filters.order}
            options={[
              ["validade-asc", "Mais próxima"],
              ["validade-desc", "Mais distante"],
            ]}
            onChange={(order) => commit({ ...filters, order })}
          />
          <OptionList
            name="lot-expiry"
            options={expiryOptions}
            selected={filters.expiry ? [filters.expiry] : []}
            onToggle={(id) =>
              commit({
                ...filters,
                expiry: filters.expiry === id ? "" : (id as LotExpiryState),
              })
            }
          />
        </FilterMenu>
        <div className="lot-filter-summary">
          <p role="status">{summary}</p>
          {chips.length > 0 && (
            <ul className="lot-filter-chips">
              {chips.map((chip) => (
                <li key={chip.key}>
                  <button type="button" onClick={chip.clear}>
                    {chip.label}
                    <span aria-hidden="true">×</span>
                    <span className="sr-only">Remover filtro</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {active && (
            <button
              type="button"
              className="text-link text-sm"
              onClick={() => commit(emptyLotColumnFilters())}
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>
    </CollapsibleFilters>
  );
}
