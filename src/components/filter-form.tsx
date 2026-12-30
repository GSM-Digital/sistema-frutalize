"use client";

import { useEffect, useRef, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

const searchDelayMs = 350;

function formFieldNames(form: HTMLFormElement | null) {
  const names = new Set<string>();
  for (const field of Array.from(form?.elements ?? [])) {
    if (
      (field instanceof HTMLInputElement ||
        field instanceof HTMLSelectElement ||
        field instanceof HTMLTextAreaElement) &&
      field.name
    )
      names.add(field.name);
  }
  return names;
}

function preservedQuery(form: HTMLFormElement | null) {
  const query = new URLSearchParams(window.location.search);
  for (const name of formFieldNames(form)) query.delete(name);
  query.delete("pagina");
  return query;
}

function filterQuery(
  entries: Iterable<[string, FormDataEntryValue]>,
  preserved = new URLSearchParams(),
) {
  const query = new URLSearchParams(preserved);
  for (const name of formFieldNamesFromEntries(entries)) query.delete(name);
  for (const [name, value] of entries) {
    if (typeof value !== "string") continue;
    const filter = name === "q" ? value.trim() : value;
    if (filter) query.append(name, filter);
  }
  query.sort();
  return query.toString();
}

function formFieldNamesFromEntries(
  entries: Iterable<[string, FormDataEntryValue]>,
) {
  const names = new Set<string>();
  for (const [name] of entries) names.add(name);
  return names;
}

export function FilterForm({
  action,
  label,
  className = "filter-bar",
  values,
  page,
  children,
  onQueryChange,
}: {
  action: string;
  label: string;
  className?: string;
  values: Record<string, string>;
  page: number;
  children: ReactNode;
  onQueryChange?: (query: string) => void;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const submittedQuery = useRef<string | null>(null);
  const [pending, startTransition] = useTransition();
  const appliedValues = new URLSearchParams(values).toString();
  const lastApplied = useRef({ values: appliedValues, page });

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (pending) return;
    const submitted = submittedQuery.current;
    const previous = lastApplied.current;
    if (
      submitted === null &&
      previous.values === appliedValues &&
      previous.page === page
    )
      return;

    submittedQuery.current = null;
    lastApplied.current = { values: appliedValues, page };
    const applied = new URLSearchParams(appliedValues);
    // Preserve the input, including typing after this request started.
    if (
      submitted === filterQuery(applied, preservedQuery(form.current)) &&
      page === 1
    )
      return;

    window.clearTimeout(timer.current);
    for (const field of Array.from(form.current?.elements ?? [])) {
      if (
        !(
          field instanceof HTMLInputElement ||
          field instanceof HTMLSelectElement
        ) ||
        !applied.has(field.name)
      )
        continue;
      const value = applied.get(field.name) ?? "";
      if (field instanceof HTMLInputElement && field.type === "checkbox") {
        field.checked = field.value === value;
      } else if (field.value !== value) {
        field.value = value;
      }
    }
  }, [appliedValues, page, pending]);

  function applyFilters() {
    window.clearTimeout(timer.current);
    if (!form.current) return;
    const query = filterQuery(
      new FormData(form.current),
      preservedQuery(form.current),
    );
    submittedQuery.current = query;
    if (onQueryChange) {
      onQueryChange(query);
      return;
    }
    startTransition(() => {
      router.replace(query ? `${action}?${query}` : action, { scroll: false });
    });
  }

  function queueSearch() {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(applyFilters, searchDelayMs);
  }

  return (
    <form
      ref={form}
      className={className}
      data-tour="page-filters"
      action={action}
      method="get"
      aria-label={label}
      aria-busy={pending || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        applyFilters();
      }}
      onChange={(event) => {
        const field = event.target;
        if (field instanceof HTMLInputElement && field.type === "search") {
          if (!(
            event.nativeEvent instanceof InputEvent &&
            event.nativeEvent.isComposing
          ))
            queueSearch();
        } else {
          applyFilters();
        }
      }}
      onCompositionStart={() => window.clearTimeout(timer.current)}
      onCompositionEnd={queueSearch}
    >
      {children}
      <button type="submit" hidden>
        Aplicar filtros
      </button>
    </form>
  );
}
