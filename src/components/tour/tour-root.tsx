"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import {
  overviewStepsForRole,
  pageGuideForPath,
  pageKeyFromPath,
  stepText,
  welcomeTextForRole,
  type TourRole,
  type TourStep,
} from "@/lib/tour/guides";
import {
  findTourTarget,
  isMobileTour,
  placeTourBubble,
  scrollTourTarget,
  spotlightBox,
  tourBlocked,
} from "@/lib/tour/dom";
import { loadTourState, saveTourState } from "@/lib/tour/persist";
import {
  emptyTourState,
  pageAlreadySeen,
  withTourUpdate,
  type TourMark,
  type TourState,
} from "@/lib/tour/state";
import "./tour.css";

function visibleSteps(steps: TourStep[]) {
  return steps.filter((step) => findTourTarget(step.targets));
}

type TourKind = "welcome" | "chooser" | "overview" | "page";

type TourRun = {
  kind: TourKind;
  steps?: TourStep[];
  index: number;
  pageKey?: string | null;
  seen: Set<string>;
};

type TourContextValue = {
  openChooser: () => void;
};

const TourContext = createContext<TourContextValue | null>(null);

export function TourRoot({
  userId,
  initialState,
  role = "admin",
  children,
}: {
  userId: string;
  initialState?: unknown;
  role?: TourRole;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const pageKey = pageKeyFromPath(pathname);
  const pageGuide = pageGuideForPath(pathname, role);
  const overviewSteps = overviewStepsForRole(role);
  const [state, setState] = useState<TourState>(emptyTourState);
  const [ready, setReady] = useState(false);
  const [run, setRun] = useState<TourRun | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [spot, setSpot] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const [bubblePos, setBubblePos] = useState({ left: 12, top: 12 });
  const [centered, setCentered] = useState(true);
  const bubbleRef = useRef<HTMLElement>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const persist = useCallback(
    (next: TourState) => {
      setState(next);
      void saveTourState(userId, next);
    },
    [userId],
  );

  useEffect(() => {
    let cancelled = false;
    void loadTourState(userId, initialState).then((loaded) => {
      if (!cancelled) {
        setState(loaded);
        setReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId, initialState]);

  const closeRun = useCallback(() => {
    setRun(null);
    setMenuOpen(false);
    targetRef.current = null;
  }, []);

  const finish = useCallback(
    (result: TourMark) => {
      const current = run;
      closeRun();
      if (!current) return;
      if (current.kind === "overview") {
        const pages: Record<string, TourMark> = {};
        current.seen.forEach((key) => {
          pages[key] = result === "done" ? "done" : result;
        });
        persist(withTourUpdate(stateRef.current, { overview: result, pages }));
        return;
      }
      if (current.kind === "page" && current.pageKey) {
        persist(
          withTourUpdate(stateRef.current, {
            pages: { [current.pageKey]: result },
          }),
        );
      }
    },
    [closeRun, persist, run],
  );

  const startOverview = useCallback(() => {
    setMenuOpen(false);
    const steps = visibleSteps(overviewSteps);
    if (!steps.length) {
      closeRun();
      return;
    }
    setRun({
      kind: "overview",
      steps,
      index: 0,
      pageKey,
      seen: new Set(pageKey ? [pageKey] : []),
    });
  }, [closeRun, overviewSteps, pageKey]);

  const startPage = useCallback(() => {
    if (!pageGuide) return;
    setMenuOpen(false);
    const steps = visibleSteps(pageGuide.steps);
    if (!steps.length) return;
    setRun({
      kind: "page",
      steps,
      index: 0,
      pageKey: pageGuide.key,
      seen: new Set([pageGuide.key]),
    });
  }, [pageGuide]);

  const showWelcome = useCallback(() => {
    setRun({ kind: "welcome", index: 0, seen: new Set() });
  }, []);

  const openChooser = useCallback(() => {
    if (run?.steps) finish("skipped");
    setMenuOpen(true);
    setRun({ kind: "chooser", index: 0, seen: new Set() });
  }, [finish, run]);

  useEffect(() => {
    if (!ready || run || menuOpen) return;
    let cancelled = false;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (cancelled || tourBlocked()) return;
      if (Date.now() - started < 800) return;
      if (!document.querySelector("h1, [data-tour='page-heading']")) return;
      window.clearInterval(timer);
      const current = stateRef.current;
      if (!current.overview) {
        showWelcome();
        return;
      }
      if (!pageKey || !pageGuide || pageAlreadySeen(current, pageKey)) return;
      startPage();
    }, 200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    ready,
    run,
    menuOpen,
    pathname,
    pageKey,
    pageGuide,
    showWelcome,
    startPage,
  ]);

  const place = useCallback(() => {
    if (!run?.steps) {
      setCentered(true);
      return;
    }
    const step = run.steps[run.index];
    const target =
      (targetRef.current && document.contains(targetRef.current)
        ? targetRef.current
        : null) ?? findTourTarget(step.targets);
    targetRef.current = target;
    const bubble = bubbleRef.current;
    if (!target || !bubble) {
      setCentered(true);
      return;
    }
    const box = spotlightBox(target);
    setSpot(box);
    setCentered(false);
    const placed = placeTourBubble(box, {
      width: bubble.offsetWidth,
      height: bubble.offsetHeight,
    });
    setBubblePos({ left: placed.left, top: placed.top });
  }, [run]);

  useEffect(() => {
    if (!run?.steps) return;
    const step = run.steps[run.index];
    const target = findTourTarget(step.targets);
    targetRef.current = target;
    if (target) scrollTourTarget(target);
    const frame = window.requestAnimationFrame(() => place());
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [run, place]);

  useEffect(() => {
    if (!run) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (run.kind === "welcome") {
          persist(
            withTourUpdate(stateRef.current, {
              overview: "later",
              pages: pageKey ? { [pageKey]: "later" } : {},
            }),
          );
          closeRun();
          return;
        }
        if (run.kind === "chooser") {
          closeRun();
          return;
        }
        finish("skipped");
        return;
      }
      if (!run.steps) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        if (run.index >= run.steps.length - 1) finish("done");
        else setRun({ ...run, index: run.index + 1 });
      }
      if (event.key === "ArrowLeft" && run.index > 0) {
        event.preventDefault();
        setRun({ ...run, index: run.index - 1 });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, finish, persist, closeRun, pageKey]);

  useEffect(() => {
    if (!run) return;
    const node = bubbleRef.current;
    node?.focus({ preventScroll: true });
  }, [run]);

  const value = useMemo(() => ({ openChooser }), [openChooser]);
  const step = run?.steps?.[run.index];
  const last = Boolean(run?.steps && run.index === run.steps.length - 1);
  const mobile = typeof window !== "undefined" && isMobileTour();

  const overlay =
    run && typeof document !== "undefined"
      ? createPortal(
          <div
            className={`tour-layer${centered || !run.steps ? " is-centered" : ""}`}
            data-tour-layer=""
          >
            <div
              className="tour-blocker"
              onClick={() => {
                if (run.kind === "chooser") closeRun();
              }}
            />
            {run.steps && !centered && (
              <div
                className="tour-spot"
                style={{
                  left: spot.left,
                  top: spot.top,
                  width: spot.width,
                  height: spot.height,
                }}
              />
            )}
            <section
              ref={bubbleRef}
              className={`tour-bubble${run.steps ? "" : " is-card"}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="tour-title"
              tabIndex={-1}
              style={
                run.steps && !centered
                  ? { left: bubblePos.left, top: bubblePos.top }
                  : undefined
              }
            >
              {run.kind === "welcome" && (
                <>
                  <div className="tour-head">
                    <h2 id="tour-title">Bem-vindo ao Sistema Frutalize</h2>
                    <button
                      type="button"
                      className="tour-close"
                      aria-label="Fechar"
                      onClick={() => {
                        persist(
                          withTourUpdate(stateRef.current, {
                            overview: "later",
                            pages: pageKey ? { [pageKey]: "later" } : {},
                          }),
                        );
                        closeRun();
                      }}
                    >
                      ×
                    </button>
                  </div>
                  <p>{welcomeTextForRole(role)}</p>
                  <div className="tour-foot">
                    <span>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          persist(
                            withTourUpdate(stateRef.current, {
                              overview: "later",
                              pages: pageKey ? { [pageKey]: "later" } : {},
                            }),
                          );
                          closeRun();
                        }}
                      >
                        Agora não
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={startOverview}
                      >
                        Conhecer o sistema
                      </button>
                    </span>
                  </div>
                </>
              )}
              {run.kind === "chooser" && (
                <>
                  <div className="tour-head">
                    <h2 id="tour-title">Tutorial</h2>
                    <button
                      type="button"
                      className="tour-close"
                      aria-label="Fechar"
                      onClick={closeRun}
                    >
                      ×
                    </button>
                  </div>
                  <p>Reveja o passo a passo quando quiser.</p>
                  <div
                    className="tour-menu"
                    style={{
                      position: "static",
                      width: "100%",
                      boxShadow: "none",
                      marginTop: "0.8rem",
                    }}
                  >
                    <button type="button" onClick={startOverview}>
                      <strong>Visão geral do sistema</strong>
                      <small>Recomeça o roteiro desde a primeira etapa.</small>
                    </button>
                    <button
                      type="button"
                      disabled={!pageGuide}
                      onClick={startPage}
                    >
                      <strong>Guia desta tela</strong>
                      <small>
                        {pageGuide
                          ? "Mostra só as orientações da tela aberta."
                          : "Esta tela ainda não tem um guia próprio. Use a visão geral."}
                      </small>
                    </button>
                  </div>
                </>
              )}
              {step && run.steps && (
                <>
                  <div className="tour-head">
                    <span className="tour-count">
                      Etapa {run.index + 1} de {run.steps.length}
                    </span>
                    <button
                      type="button"
                      className="tour-close"
                      aria-label="Fechar guia"
                      onClick={() => finish("skipped")}
                    >
                      ×
                    </button>
                  </div>
                  <div className="tour-progress" aria-hidden="true">
                    <i
                      style={{
                        width: `${Math.round(((run.index + 1) / run.steps.length) * 100)}%`,
                      }}
                    />
                  </div>
                  <h3 id="tour-title">{step.title}</h3>
                  <p>{stepText(step, mobile)}</p>
                  <div className="tour-foot">
                    {last ? (
                      <span />
                    ) : (
                      <button
                        type="button"
                        className="tour-skip"
                        onClick={() => finish("skipped")}
                      >
                        {run.kind === "page" ? "Dispensar" : "Pular"}
                      </button>
                    )}
                    <span>
                      {run.index > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() =>
                            setRun({ ...run, index: run.index - 1 })
                          }
                        >
                          Voltar
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() =>
                          last
                            ? finish("done")
                            : setRun({ ...run, index: run.index + 1 })
                        }
                      >
                        {last ? "Concluir" : "Próximo"}
                      </button>
                    </span>
                  </div>
                </>
              )}
            </section>
          </div>,
          document.body,
        )
      : null;

  return (
    <TourContext.Provider value={value}>
      {children}
      {overlay}
    </TourContext.Provider>
  );
}

export function TourHeader() {
  const tour = useContext(TourContext);
  return (
    <header className="tour-header">
      <button
        type="button"
        className="tour-trigger"
        data-tour="tour-button"
        aria-label="Tutorial"
        onClick={() => tour?.openChooser()}
      >
        <span className="tour-trigger-icon" aria-hidden="true">
          ?
        </span>
        <span>Tutorial</span>
      </button>
    </header>
  );
}
