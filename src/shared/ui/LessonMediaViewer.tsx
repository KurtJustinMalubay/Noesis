import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { X, ZoomIn, ZoomOut } from "lucide-react";

export type LessonMedia =
  | { kind: "image"; src: string; alt: string; title?: string }
  | { kind: "diagram"; svg: string; title: string };

interface LessonMediaViewerProps {
  media: LessonMedia;
  onClose: () => void;
}

const MAX_ZOOM = 5;
const MIN_ZOOM = 0.5;

export function LessonMediaViewer({
  media,
  onClose,
}: LessonMediaViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const zoomRef = useRef(zoom);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ distance: number; zoom: number } | null>(null);
  const dragStartRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    panX: number;
    panY: number;
  } | null>(null);
  onCloseRef.current = onClose;
  zoomRef.current = zoom;

  const setZoomClamped = (nextRaw: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextRaw));
    zoomRef.current = next;
    setZoom(next);
    if (next <= 1) {
      dragStartRef.current = null;
      setPan({ x: 0, y: 0 });
      setIsPanning(false);
    }
  };

  const changeZoom = (change: number) => {
    setZoomClamped(zoomRef.current + change);
  };
  const changeZoomRef = useRef(changeZoom);
  changeZoomRef.current = changeZoom;

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        changeZoomRef.current(0.25);
      } else if (event.key === "-") {
        event.preventDefault();
        changeZoomRef.current(-0.25);
      } else if (event.key === "0") {
        changeZoomRef.current(1 - zoomRef.current);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  const getPinchDistance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (activePointersRef.current.size === 2) {
      const [p1, p2] = Array.from(activePointersRef.current.values());
      pinchStartRef.current = {
        distance: Math.max(1, getPinchDistance(p1, p2)),
        zoom: zoomRef.current,
      };
      dragStartRef.current = null;
      setIsPanning(false);
      return;
    }
    if (zoomRef.current <= 1) return;
    event.preventDefault();
    dragStartRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    setIsPanning(true);
  };

  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(event.pointerId)) {
      activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(activePointersRef.current.values());
      const dist = getPinchDistance(p1, p2);
      setZoomClamped(pinchStartRef.current.zoom * (dist / pinchStartRef.current.distance));
      return;
    }
    const start = dragStartRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    setPan({
      x: start.panX + event.clientX - start.clientX,
      y: start.panY + event.clientY - start.clientY,
    });
  };

  const finishPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(event.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (dragStartRef.current?.pointerId === event.pointerId) {
      dragStartRef.current = null;
      setIsPanning(false);
    }
  };

  const themeRoot =
    document.querySelector<HTMLElement>(".app-shell[data-theme]") ??
    document.documentElement;
  const activeTheme = themeRoot.getAttribute("data-theme") ?? undefined;
  const themeBackground =
    getComputedStyle(themeRoot).getPropertyValue("--color-app-bg").trim() ||
    "#f5f6f3";
  const label =
    media.kind === "image"
      ? media.alt || media.title || "Enlarged image"
      : media.title;

  return createPortal(
    <div
      data-theme={activeTheme}
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden p-0 outline-none shell:p-4"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.52)" }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="group relative flex h-[100dvh] w-screen items-center justify-center overflow-hidden rounded-none shell:h-[75vh] shell:w-[74vw] shell:rounded-xl"
        style={{ backgroundColor: themeBackground }}
        onWheel={(event) => {
          if (!event.ctrlKey) return;
          event.preventDefault();
          changeZoom(event.deltaY < 0 ? 0.25 : -0.25);
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close media viewer"
          className="absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] shadow-md hover:bg-[var(--color-hover)] shell:h-9 shell:w-9"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div
          className={`flex h-full w-full items-center justify-center overflow-hidden p-3 pt-[max(3.5rem,env(safe-area-inset-top))] pb-[max(4.5rem,env(safe-area-inset-bottom))] shell:p-4 ${
            zoom > 1 ? (isPanning ? "cursor-grabbing" : "cursor-grab") : ""
          }`}
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={finishPan}
          onPointerCancel={finishPan}
          onDoubleClick={() => setZoomClamped(zoomRef.current > 1 ? 1 : 2)}
          style={{ touchAction: "none" }}
        >
          {media.kind === "image" ? (
            <img
              src={media.src}
              alt={media.alt}
              draggable={false}
              className={`pointer-events-none max-h-full max-w-full select-none object-contain ${
                isPanning || pinchStartRef.current
                  ? ""
                  : "transition-transform duration-150 ease-out motion-reduce:transition-none"
              }`}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                transformOrigin: "center center",
              }}
            />
          ) : (
            <div
              role="img"
              aria-label={media.title}
              className="pointer-events-none flex h-full w-full items-center justify-center [&_svg]:!max-h-full [&_svg]:!max-w-full"
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                transformOrigin: "center center",
              }}
              dangerouslySetInnerHTML={{ __html: media.svg }}
            />
          )}
        </div>
        <div className="touch-reveal absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] p-1 opacity-100 shadow-md transition-opacity shell:bottom-3 shell:left-auto shell:right-3 shell:translate-x-0 shell:opacity-0 shell:group-hover:opacity-100 shell:focus-within:opacity-100">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => changeZoom(-0.25)}
            disabled={zoom <= MIN_ZOOM}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] hover:bg-[var(--color-hover)] disabled:opacity-40 shell:h-9 shell:w-9"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Reset zoom"
            onClick={() => setZoomClamped(1)}
            className="inline-flex h-11 min-w-[3.25rem] items-center justify-center rounded-full px-2 font-mono text-[12px] tabular-nums text-[var(--color-ink)] hover:bg-[var(--color-hover)] shell:h-9"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => changeZoom(0.25)}
            disabled={zoom >= MAX_ZOOM}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] hover:bg-[var(--color-hover)] disabled:opacity-40 shell:h-9 shell:w-9"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
