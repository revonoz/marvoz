"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CircleHelp } from "lucide-react";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const VIEWPORT_PADDING = 12;
const TRIGGER_GAP = 8;
const HOVER_CLOSE_DELAY_MS = 120;
const HEADER_CONTROL_SELECTOR =
  'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
const TIP_TRIGGER_HIT_OUTSET = 6;

interface ActiveTip {
  id: string;
  pinned: boolean;
}

interface ActiveElements {
  id: string | null;
  trigger: HTMLButtonElement | null;
  tooltip: HTMLDivElement | null;
}

interface PortalTipContextValue {
  active: ActiveTip | null;
  openHover: (id: string) => void;
  scheduleCloseHover: (id: string) => void;
  cancelCloseHover: () => void;
  openFocus: (id: string) => void;
  toggleClick: (id: string) => void;
  closeIfId: (id: string) => void;
  close: () => void;
  registerActiveElements: (
    id: string,
    trigger: HTMLButtonElement | null,
    tooltip: HTMLDivElement | null,
  ) => void;
}

const PortalTipContext = createContext<PortalTipContextValue | null>(null);

export function PortalTipProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveTip | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const activeElsRef = useRef<ActiveElements>({
    id: null,
    trigger: null,
    tooltip: null,
  });

  const cancelCloseHover = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    cancelCloseHover();
    activeElsRef.current = { id: null, trigger: null, tooltip: null };
    setActive(null);
  }, [cancelCloseHover]);

  const closeIfId = useCallback(
    (id: string) => {
      cancelCloseHover();
      if (activeElsRef.current.id === id) {
        activeElsRef.current = { id: null, trigger: null, tooltip: null };
      }
      setActive((prev) => (prev?.id === id ? null : prev));
    },
    [cancelCloseHover],
  );

  const openHover = useCallback(
    (id: string) => {
      cancelCloseHover();
      setActive((prev) => (prev?.id === id ? prev : { id, pinned: false }));
    },
    [cancelCloseHover],
  );

  const scheduleCloseHover = useCallback(
    (id: string) => {
      cancelCloseHover();
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        setActive((prev) =>
          prev && prev.id === id && !prev.pinned ? null : prev,
        );
      }, HOVER_CLOSE_DELAY_MS);
    },
    [cancelCloseHover],
  );

  const openFocus = useCallback(
    (id: string) => {
      cancelCloseHover();
      setActive((prev) => (prev?.id === id ? prev : { id, pinned: false }));
    },
    [cancelCloseHover],
  );

  const toggleClick = useCallback(
    (id: string) => {
      cancelCloseHover();
      setActive((prev) =>
        prev?.id === id && prev.pinned ? null : { id, pinned: true },
      );
    },
    [cancelCloseHover],
  );

  const registerActiveElements = useCallback(
    (
      id: string,
      trigger: HTMLButtonElement | null,
      tooltip: HTMLDivElement | null,
    ) => {
      activeElsRef.current = { id, trigger, tooltip };
    },
    [],
  );

  const hasActive = active !== null;

  // Register global Escape & outside-pointer listeners only while a tooltip is open
  useEffect(() => {
    if (!hasActive) {
      activeElsRef.current = { id: null, trigger: null, tooltip: null };
      return;
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        close();
      }
    }

    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node | null;
      const { trigger, tooltip } = activeElsRef.current;
      if (
        target &&
        (trigger?.contains(target) || tooltip?.contains(target))
      ) {
        return;
      }
      close();
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [hasActive, close]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const value = useMemo<PortalTipContextValue>(
    () => ({
      active,
      openHover,
      scheduleCloseHover,
      cancelCloseHover,
      openFocus,
      toggleClick,
      closeIfId,
      close,
      registerActiveElements,
    }),
    [
      active,
      openHover,
      scheduleCloseHover,
      cancelCloseHover,
      openFocus,
      toggleClick,
      closeIfId,
      close,
      registerActiveElements,
    ],
  );

  return (
    <PortalTipContext.Provider value={value}>
      {children}
    </PortalTipContext.Provider>
  );
}

interface TooltipPosition {
  top: number;
  left: number;
  arrowLeft: number;
  placement: "top" | "bottom";
}

export function PortalTip({
  label,
  text,
  className = "",
}: {
  label: string;
  text: string;
  className?: string;
}) {
  const ctx = useContext(PortalTipContext);
  const reactId = useId();
  const id = `portal-tip-${reactId}`;
  const tooltipId = `${id}-content`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<TooltipPosition | null>(null);

  const isOpen = ctx?.active?.id === id;
  const closeIfId = ctx?.closeIfId;
  const registerActiveElements = ctx?.registerActiveElements;

  // Clear active tooltip if this instance unmounts while open
  useEffect(() => {
    return () => {
      closeIfId?.(id);
    };
  }, [closeIfId, id]);

  // Register active DOM nodes, compute viewport-clamped position, and track scroll/resize only while open
  useIsomorphicLayoutEffect(() => {
    if (!isOpen) {
      setPos(null);
      return;
    }

    registerActiveElements?.(id, triggerRef.current, tooltipRef.current);

    function updatePosition() {
      const triggerEl = triggerRef.current;
      const tipEl = tooltipRef.current;
      if (!triggerEl || !tipEl) return;

      const triggerRect = triggerEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      if (
        triggerRect.bottom < 0 ||
        triggerRect.top > vh ||
        triggerRect.right < 0 ||
        triggerRect.left > vw
      ) {
        closeIfId?.(id);
        return;
      }

      const tipRect = tipEl.getBoundingClientRect();
      const triggerCenterX = triggerRect.left + triggerRect.width / 2;
      const rawLeft = triggerCenterX - tipRect.width / 2;
      const maxLeft = Math.max(
        VIEWPORT_PADDING,
        vw - tipRect.width - VIEWPORT_PADDING,
      );
      const left = Math.min(Math.max(rawLeft, VIEWPORT_PADDING), maxLeft);

      const spaceAbove = triggerRect.top - VIEWPORT_PADDING;
      const spaceBelow = vh - triggerRect.bottom - VIEWPORT_PADDING;

      let placement: "top" | "bottom" = "top";
      if (
        spaceAbove < tipRect.height + TRIGGER_GAP &&
        spaceBelow > spaceAbove
      ) {
        placement = "bottom";
      }

      let rawTop =
        placement === "top"
          ? triggerRect.top - tipRect.height - TRIGGER_GAP
          : triggerRect.bottom + TRIGGER_GAP;

      const headerEl = triggerEl.closest("header");
      if (headerEl) {
        const headerPosition = window.getComputedStyle(headerEl).position;
        if (headerPosition === "sticky" || headerPosition === "fixed") {
          const headerRect = headerEl.getBoundingClientRect();
          const belowHeaderTop =
            Math.max(triggerRect.bottom, headerRect.bottom) + TRIGGER_GAP;
          const fitsBelowHeader =
            vh - belowHeaderTop - VIEWPORT_PADDING >= tipRect.height;

          if (
            placement === "top" &&
            rawTop < headerRect.bottom &&
            fitsBelowHeader
          ) {
            placement = "bottom";
            rawTop = triggerRect.bottom + TRIGGER_GAP;
          }

          if (placement === "bottom" && rawTop < belowHeaderTop) {
            const tipRight = left + tipRect.width;
            const tipBottom = rawTop + tipRect.height;
            const headerControls =
              headerEl.querySelectorAll<HTMLElement>(HEADER_CONTROL_SELECTOR);
            let obstructsHeaderControl = false;

            for (const control of headerControls) {
              if (control === triggerEl || triggerEl.contains(control)) {
                continue;
              }
              const r = control.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;

              const pad = control.hasAttribute("aria-expanded")
                ? TIP_TRIGGER_HIT_OUTSET
                : 0;
              const overlapsCandidate =
                left < r.right + pad &&
                tipRight > r.left - pad &&
                rawTop < r.bottom + pad &&
                tipBottom > r.top - pad;
              const isWrappedBelowTrigger = r.top >= triggerRect.bottom - 2;

              if (overlapsCandidate || isWrappedBelowTrigger) {
                obstructsHeaderControl = true;
                break;
              }
            }

            if (obstructsHeaderControl) {
              rawTop = belowHeaderTop;
            }
          }
        }
      }

      const top = Math.min(
        Math.max(rawTop, VIEWPORT_PADDING),
        Math.max(VIEWPORT_PADDING, vh - tipRect.height - VIEWPORT_PADDING),
      );

      const arrowLeft = Math.min(
        Math.max(triggerCenterX - left, 14),
        Math.max(14, tipRect.width - 14),
      );

      setPos({ top, left, arrowLeft, placement });
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, {
      capture: true,
      passive: true,
    });
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [closeIfId, id, isOpen, registerActiveElements, text]);

  if (!ctx) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-describedby={isOpen ? tooltipId : undefined}
        aria-expanded={isOpen}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") {
            ctx.openHover(id);
          }
        }}
        onPointerLeave={(e) => {
          if (
            e.pointerType === "mouse" &&
            document.activeElement !== triggerRef.current
          ) {
            ctx.scheduleCloseHover(id);
          }
        }}
        onFocus={() => ctx.openFocus(id)}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (
            next &&
            (triggerRef.current?.contains(next) ||
              tooltipRef.current?.contains(next))
          ) {
            return;
          }
          ctx.closeIfId(id);
        }}
        onClick={(e) => {
          e.stopPropagation();
          ctx.toggleClick(id);
        }}
        className={`no-print relative inline-flex h-5 w-5 shrink-0 cursor-pointer select-none touch-manipulation items-center justify-center rounded-full align-middle transition-[background-color,color,transform] duration-150 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32] focus-visible:ring-offset-1 focus-visible:ring-offset-[#F5F4F0] before:absolute before:-inset-1.5 before:content-[''] motion-reduce:transition-none motion-reduce:active:scale-100 ${
          isOpen
            ? "bg-[#143D32] text-[#F5F4F0]"
            : "text-[#555E5B] hover:bg-[#143D32]/10 hover:text-[#143D32]"
        } ${className}`}
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            tabIndex={-1}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") {
                ctx.cancelCloseHover();
              }
            }}
            onPointerLeave={(e) => {
              if (
                e.pointerType === "mouse" &&
                document.activeElement !== triggerRef.current
              ) {
                ctx.scheduleCloseHover(id);
              }
            }}
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (
                next &&
                (triggerRef.current?.contains(next) ||
                  tooltipRef.current?.contains(next))
              ) {
                return;
              }
              ctx.closeIfId(id);
            }}
            style={
              pos
                ? { top: pos.top, left: pos.left }
                : { top: 0, left: 0, visibility: "hidden" }
            }
            className="no-print fixed z-50 w-max max-w-[min(280px,calc(100vw-24px))] break-words rounded-xl border border-[#0F2E26] bg-[#143D32] px-3 py-2 text-left font-sans text-xs font-normal normal-case leading-relaxed tracking-normal text-[#F5F4F0] shadow-lg shadow-[#181C1B]/20 outline-none"
          >
            {text}
            {pos && (
              <span
                aria-hidden="true"
                style={{ left: pos.arrowLeft }}
                className={`pointer-events-none absolute h-2 w-2 -translate-x-1/2 rotate-45 bg-[#143D32] ${
                  pos.placement === "top"
                    ? "-bottom-[5px] border-b border-r border-[#0F2E26]"
                    : "-top-[5px] border-l border-t border-[#0F2E26]"
                }`}
              />
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
