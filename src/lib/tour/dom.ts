export function isMobileTour() {
  return window.innerWidth <= 1023;
}

export function isVisibleTarget(
  element: Element | null,
): element is HTMLElement {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const style = window.getComputedStyle(element);
  return (
    style.visibility !== "hidden" &&
    style.display !== "none" &&
    Number(style.opacity) > 0.05
  );
}

export function findTourTarget(selectors: string[]) {
  for (const selector of selectors) {
    try {
      const found = [...document.querySelectorAll(selector)].find(
        isVisibleTarget,
      );
      if (found) return found;
    } catch {
      // Seletor inválido é ignorado para o guia seguir com o próximo fallback.
    }
  }
  return null;
}

export function tourBlocked() {
  if (document.querySelector(".mobile-nav-panel-open")) return true;
  if (document.querySelector(".sidebar-controls-open")) return true;
  const modal = document.querySelector('[aria-modal="true"]');
  if (modal && !modal.closest("[data-tour-layer]")) return true;
  return false;
}

export function scrollTourTarget(target: HTMLElement) {
  const rect = target.getBoundingClientRect();
  const block = rect.height > window.innerHeight * 0.6 ? "start" : "center";
  try {
    target.scrollIntoView({ behavior: "smooth", block, inline: "nearest" });
  } catch {
    target.scrollIntoView();
  }
}

export type SpotBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export function spotlightBox(target: HTMLElement, pad = 6): SpotBox {
  const rect = target.getBoundingClientRect();
  const left = Math.max(4, rect.left - pad);
  const top = Math.max(4, rect.top - pad);
  const right = Math.min(window.innerWidth - 4, rect.right + pad);
  const bottom = Math.min(window.innerHeight - 4, rect.bottom + pad);
  return {
    left,
    top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

export function placeTourBubble(
  spot: SpotBox,
  bubble: { width: number; height: number },
) {
  const margin = 12;
  const gap = 14;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const bw = bubble.width;
  const bh = bubble.height;
  const cx = spot.left + spot.width / 2;
  const cy = spot.top + spot.height / 2;
  const clampX = (x: number) => Math.min(Math.max(margin, x), vw - bw - margin);
  const clampY = (y: number) => Math.min(Math.max(margin, y), vh - bh - margin);
  const options = {
    bottom: {
      fits: spot.top + spot.height + gap + bh <= vh - margin,
      left: clampX(cx - bw / 2),
      top: spot.top + spot.height + gap,
    },
    top: {
      fits: spot.top - gap - bh >= margin,
      left: clampX(cx - bw / 2),
      top: spot.top - gap - bh,
    },
    right: {
      fits: spot.left + spot.width + gap + bw <= vw - margin,
      left: spot.left + spot.width + gap,
      top: clampY(cy - bh / 2),
    },
    left: {
      fits: spot.left - gap - bw >= margin,
      left: spot.left - gap - bw,
      top: clampY(cy - bh / 2),
    },
  } as const;
  const nearLeft = spot.left < vw * 0.34;
  const order = isMobileTour()
    ? (["bottom", "top"] as const)
    : nearLeft
      ? (["right", "bottom", "top", "left"] as const)
      : (["bottom", "right", "top", "left"] as const);
  const side = order.find((name) => options[name].fits);
  if (!side) {
    return {
      side: null,
      left: clampX(cx - bw / 2),
      top: Math.max(margin, vh - bh - margin),
    };
  }
  return { side, left: options[side].left, top: options[side].top };
}
