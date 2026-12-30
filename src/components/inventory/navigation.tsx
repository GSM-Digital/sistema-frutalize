"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon";
import {
  dashboardNavGroups,
  isNavActive,
  mobileActiveIndex,
  mobileBarItems,
} from "@/lib/navigation";
import { navTourId } from "@/lib/tour/guides";
import { AccountMenu, type AccountMenuProfile } from "./account-menu";

export function Navigation({ account }: { account: AccountMenuProfile }) {
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const menuOpen = openPath === pathname;
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<number | null>(null);
  const contentTouchStart = useRef<number | null>(null);
  const moreTouchStart = useRef<number | null>(null);
  const suppressMoreClick = useRef(false);
  const suppressHandleClick = useRef(false);
  const ignoreScrollUntil = useRef(0);
  const moreButton = useRef<HTMLButtonElement>(null);
  const sheetHandle = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const setMenuOpen = (next: boolean) => setOpenPath(next ? pathname : null);

  useEffect(() => {
    const mobileNavigation = window.matchMedia("(max-width: 1023px)");
    const onChange = () => {
      if (!mobileNavigation.matches) setOpenPath(null);
    };
    mobileNavigation.addEventListener("change", onChange);
    return () => mobileNavigation.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const sidebar = document.querySelector<HTMLElement>(".sidebar");
    if (!sidebar) return;
    const mobile = window.matchMedia("(max-width: 639px)");
    let previousY = window.scrollY;
    let travel = 0;
    const onScroll = () => {
      const currentY = window.scrollY;
      const delta = currentY - previousY;
      previousY = currentY;
      if (performance.now() < ignoreScrollUntil.current) {
        sidebar.classList.remove("sidebar-hidden");
        travel = 0;
        return;
      }
      if (!mobile.matches || menuOpen || currentY < 32) {
        sidebar.classList.remove("sidebar-hidden");
        travel = 0;
        return;
      }
      travel = Math.sign(travel) === Math.sign(delta) ? travel + delta : delta;
      if (travel > 16) {
        sidebar.classList.add("sidebar-hidden");
        travel = 0;
      } else if (travel < -12) {
        sidebar.classList.remove("sidebar-hidden");
        travel = 0;
      }
    };
    const onResize = () => {
      if (!mobile.matches) sidebar.classList.remove("sidebar-hidden");
      previousY = window.scrollY;
      travel = 0;
    };
    if (menuOpen) sidebar.classList.remove("sidebar-hidden");
    window.addEventListener("scroll", onScroll, { passive: true });
    mobile.addEventListener("change", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll);
      mobile.removeEventListener("change", onResize);
      sidebar.classList.remove("sidebar-hidden");
    };
  }, [menuOpen, pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const root = document.documentElement;
    const appBody = document.querySelector<HTMLElement>(".app-body");
    const brand = document.querySelector<HTMLElement>(".sidebar .brand");
    const previous = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overflow: body.style.overflow,
      rootOverflow: root.style.overflow,
      appInert: appBody?.inert,
      brandInert: brand?.inert,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    body.style.overflow = "hidden";
    root.style.overflow = "hidden";
    if (appBody) appBody.inert = true;
    if (brand) brand.inert = true;
    const focus = window.requestAnimationFrame(() =>
      sheetHandle.current?.focus(),
    );
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenPath(null);
        moreButton.current?.focus();
      }
      if (event.key !== "Tab" || !sheet.current) return;
      const focusable = Array.from(
        sheet.current.querySelectorAll<HTMLElement>(
          "a[href],button:not([disabled])",
        ),
      );
      if (!focusable.length) return;
      if (event.shiftKey && document.activeElement === focusable[0]) {
        event.preventDefault();
        focusable.at(-1)?.focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === focusable.at(-1)
      ) {
        event.preventDefault();
        focusable[0].focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(focus);
      window.removeEventListener("keydown", onKeyDown);
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.width = previous.width;
      body.style.overflow = previous.overflow;
      root.style.overflow = previous.rootOverflow;
      if (appBody) appBody.inert = previous.appInert ?? false;
      if (brand) brand.inert = previous.brandInert ?? false;
      ignoreScrollUntil.current = performance.now() + 180;
      if (window.location.pathname === pathname) window.scrollTo(0, scrollY);
    };
  }, [menuOpen, pathname]);

  function releaseDrag(clientY: number) {
    if (dragStart.current === null) return;
    const distance = Math.max(0, clientY - dragStart.current);
    dragStart.current = null;
    setDragging(false);
    setDragOffset(0);
    if (distance > 80) setMenuOpen(false);
    if (distance > 5) suppressHandleClick.current = true;
  }
  const isActive = (href: string) => isNavActive(pathname, href);
  const mobileItems = mobileBarItems(account.role);
  const sidebarGroups = dashboardNavGroups(account.role);
  const activeIndex = mobileActiveIndex(mobileItems, pathname, menuOpen);
  return (
    <>
      <nav className="main-nav" aria-label="Menu principal">
        {sidebarGroups.map(({ label, links }) => (
          <div
            key={links[0]?.href ?? label}
            className="nav-section"
            role="group"
            aria-label={label}
          >
            <div className="nav-section-items">
              {links.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={`nav-item${isActive(item.href) ? " nav-active" : ""}`}
                  data-tour={navTourId(item.href)}
                >
                  <span aria-hidden="true" className="nav-icon">
                    <Icon name={item.icon} />
                  </span>
                  <span className="nav-item-label nav-label-full">
                    {item.label}
                  </span>
                  <span className="nav-item-label nav-label-short">
                    {item.shortLabel}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <nav className="mobile-nav" aria-label="Menu móvel">
        <span
          hidden={activeIndex < 0}
          className="mobile-nav-indicator"
          aria-hidden="true"
          style={{
            transform: `translateX(calc(${activeIndex * 100}% + ${activeIndex * 0.15}rem))`,
          }}
        />
        {mobileItems.map((item, index) => {
          const className = `mobile-nav-link${index === activeIndex ? " mobile-nav-active" : ""}`;
          const content = (
            <>
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </>
          );
          return item.href ? (
            <Link
              key={item.id}
              href={item.href}
              className={className}
              aria-current={
                isNavActive(pathname, item.href) ? "page" : undefined
              }
              onClick={() => setMenuOpen(false)}
            >
              {content}
            </Link>
          ) : (
            <button
              key={item.id}
              ref={moreButton}
              type="button"
              className={`${className} mobile-nav-more`}
              data-tour="mobile-menu"
              aria-expanded={menuOpen}
              aria-controls="mobile-more-sheet"
              onClick={() => {
                if (suppressMoreClick.current) {
                  suppressMoreClick.current = false;
                  return;
                }
                setMenuOpen(!menuOpen);
              }}
              onTouchStart={(event) => {
                moreTouchStart.current = event.touches[0]?.clientY ?? null;
              }}
              onTouchEnd={(event) => {
                if (moreTouchStart.current === null) return;
                const distance =
                  moreTouchStart.current -
                  (event.changedTouches[0]?.clientY ?? moreTouchStart.current);
                moreTouchStart.current = null;
                if (distance > 35) {
                  suppressMoreClick.current = true;
                  setMenuOpen(true);
                  window.setTimeout(() => {
                    suppressMoreClick.current = false;
                  }, 450);
                }
              }}
            >
              {content}
            </button>
          );
        })}
      </nav>
      <button
        type="button"
        className={`mobile-nav-backdrop${menuOpen ? " mobile-nav-backdrop-open" : ""}`}
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
      />
      <div
        id="mobile-more-sheet"
        ref={sheet}
        className={`mobile-nav-panel${menuOpen ? " mobile-nav-panel-open" : ""}`}
        role="dialog"
        aria-modal={menuOpen}
        aria-labelledby="mobile-nav-panel-title"
        aria-hidden={!menuOpen}
        inert={!menuOpen}
        style={
          menuOpen
            ? {
                transform: `translateY(${dragOffset}px)`,
                transition: dragging ? "none" : undefined,
              }
            : undefined
        }
      >
        <button
          ref={sheetHandle}
          type="button"
          className="mobile-nav-handle"
          aria-label="Deslize para baixo ou toque para fechar o menu"
          onClick={() => {
            if (suppressHandleClick.current) {
              suppressHandleClick.current = false;
              return;
            }
            setMenuOpen(false);
          }}
          onPointerDown={(event) => {
            dragStart.current = event.clientY;
            setDragging(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (dragStart.current !== null)
              setDragOffset(Math.max(0, event.clientY - dragStart.current));
          }}
          onPointerUp={(event) => {
            releaseDrag(event.clientY);
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => {
            dragStart.current = null;
            setDragging(false);
            setDragOffset(0);
          }}
        >
          <span aria-hidden="true" />
        </button>
        <div
          className="mobile-nav-panel-content"
          onTouchStart={(event) => {
            contentTouchStart.current =
              event.currentTarget.scrollTop === 0
                ? (event.touches[0]?.clientY ?? null)
                : null;
          }}
          onTouchEnd={(event) => {
            if (contentTouchStart.current === null) return;
            const distance =
              (event.changedTouches[0]?.clientY ?? contentTouchStart.current) -
              contentTouchStart.current;
            contentTouchStart.current = null;
            if (distance > 90 && event.currentTarget.scrollTop === 0)
              setMenuOpen(false);
          }}
        >
          <div className="mobile-nav-panel-heading">
            <p id="mobile-nav-panel-title" className="mobile-nav-panel-title">
              Menu
            </p>
          </div>
          <nav className="mobile-nav-panel-links" aria-label="Áreas do sistema">
            {sidebarGroups.map(({ label, links }) => (
              <div
                key={links[0]?.href ?? label}
                className="mobile-nav-panel-group"
                role="group"
                aria-label={label}
              >
                {links.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive(item.href) ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <AccountMenu account={account} onClose={() => setMenuOpen(false)} />
        </div>
      </div>
    </>
  );
}
