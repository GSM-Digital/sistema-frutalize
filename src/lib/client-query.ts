import type { SearchParams } from "@/lib/inventory/types";

export function replaceClientQuery(path: string, query: string) {
  const url = query ? `${path}?${query}` : path;
  window.history.replaceState(window.history.state, "", url);
}

export function searchParamsFromLocation(
  search = window.location.search,
): SearchParams {
  const params: SearchParams = {};
  const query = new URLSearchParams(search);
  for (const key of new Set(query.keys())) {
    const values = query.getAll(key).filter(Boolean);
    if (!values.length) continue;
    params[key] = values.length > 1 ? values : values[0];
  }
  return params;
}
