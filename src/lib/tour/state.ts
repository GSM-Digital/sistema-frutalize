export const tourMarks = ["done", "skipped", "later"] as const;
export type TourMark = (typeof tourMarks)[number];

export type TourState = {
  overview?: TourMark;
  pages: Record<string, TourMark>;
  updatedAt?: string;
};

export const emptyTourState = (): TourState => ({ pages: {} });

export function tourStorageKey(userId: string) {
  return `frutalize-tour-v1:${userId}`;
}

function isTourMark(value: unknown): value is TourMark {
  return tourMarks.includes(value as TourMark);
}

export function parseTourState(value: unknown): TourState {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return emptyTourState();
  const record = value as Record<string, unknown>;
  const pages: Record<string, TourMark> = {};
  if (
    record.pages &&
    typeof record.pages === "object" &&
    !Array.isArray(record.pages)
  ) {
    for (const [key, mark] of Object.entries(
      record.pages as Record<string, unknown>,
    )) {
      if (key && isTourMark(mark)) pages[key] = mark;
    }
  }
  return {
    overview: isTourMark(record.overview) ? record.overview : undefined,
    pages,
    updatedAt:
      typeof record.updatedAt === "string" ? record.updatedAt : undefined,
  };
}

export function readLocalTourState(userId: string): TourState {
  try {
    return parseTourState(
      JSON.parse(window.localStorage.getItem(tourStorageKey(userId)) ?? "null"),
    );
  } catch {
    return emptyTourState();
  }
}

export function writeLocalTourState(userId: string, state: TourState) {
  try {
    window.localStorage.setItem(tourStorageKey(userId), JSON.stringify(state));
  } catch {
    // A prévia continua só com o estado em memória se o navegador bloquear o armazenamento.
  }
}

export function mergeTourState(
  local: TourState | null,
  remote: TourState | null,
): TourState {
  if (!local && !remote) return emptyTourState();
  if (!local) return parseTourState(remote);
  if (!remote) return parseTourState(local);
  const localTime = local.updatedAt ?? "";
  const remoteTime = remote.updatedAt ?? "";
  const newer = remoteTime > localTime ? remote : local;
  const older = newer === remote ? local : remote;
  return {
    overview: newer.overview ?? older.overview,
    pages: { ...older.pages, ...newer.pages },
    updatedAt: newer.updatedAt ?? older.updatedAt,
  };
}

export function withTourUpdate(
  current: TourState,
  change: { overview?: TourMark; pages?: Record<string, TourMark> },
): TourState {
  return {
    overview: change.overview ?? current.overview,
    pages: { ...current.pages, ...change.pages },
    updatedAt: new Date().toISOString(),
  };
}

export function pageAlreadySeen(state: TourState, pageKey: string) {
  return Boolean(state.pages[pageKey]);
}
