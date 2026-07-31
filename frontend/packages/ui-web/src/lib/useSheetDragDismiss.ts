import { useRef, type PointerEvent, type RefObject } from "react";

// The native bottom-sheet gesture, separated from Sheet.tsx's markup for the same reason
// useOtpCells.ts exists: this is where the component is actually subtle, not the styling.

/** Drag the grab handle down past this many pixels to dismiss. Exported (and the comparison kept in
 *  its own pure function below) so the threshold is checkable without a rendered component or a real
 *  pointer gesture. */
export const DRAG_DISMISS_THRESHOLD_PX = 80;

export function shouldDismissFromDrag(
  deltaY: number,
  thresholdPx: number = DRAG_DISMISS_THRESHOLD_PX,
): boolean {
  return deltaY > thresholdPx;
}

export interface SheetDragDismissApi {
  contentRef: RefObject<HTMLDivElement | null>;
  /** The (visible or `sr-only`) `SheetPrimitive.Close` this hook clicks programmatically once the
   *  drag crosses the threshold — reusing the real close path rather than reaching into Radix's
   *  internal open/close state directly. */
  closeRef: RefObject<HTMLButtonElement | null>;
  handlePointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  handlePointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  handlePointerUp: (event: PointerEvent<HTMLDivElement>) => void;
}

/**
 * Wires a grab handle's pointer events to a drag-to-dismiss gesture on the sheet content it is
 * attached to. `enabled` gates all three handlers so a caller can pass this hook's handlers
 * unconditionally and still have `enableDragDismiss={false}` be a true no-op.
 *
 * The transform is applied by DIRECT STYLE MUTATION on `contentRef`, not React state — a re-render
 * per `pointermove` is unnecessary work on exactly the low-end Android hardware this feature is for.
 * The CSS transition is switched off for the same reason during an active drag (`transition: "none"`)
 * so the content does not lag a 200ms ease behind the finger, and restored on release for the
 * snap-back — `Sheet.tsx`'s `motion-reduce:transition-none` utility is what collapses THAT restored
 * transition to instant under a reduced-motion preference; the drag itself is unaffected either way,
 * since it is a direct, user-driven manipulation, not an animation played at the user.
 */
export function useSheetDragDismiss(enabled: boolean): SheetDragDismissApi {
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dragStartY = useRef<number | null>(null);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!enabled) return;
    dragStartY.current = event.clientY;
    if (contentRef.current) contentRef.current.style.transition = "none";
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragStartY.current === null || !contentRef.current) return;
    const delta = Math.max(0, event.clientY - dragStartY.current);
    contentRef.current.style.transform = delta > 0 ? `translateY(${delta}px)` : "";
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    if (dragStartY.current === null || !contentRef.current) return;
    const delta = Math.max(0, event.clientY - dragStartY.current);
    dragStartY.current = null;
    contentRef.current.style.transition = "";
    contentRef.current.style.transform = "";
    if (shouldDismissFromDrag(delta)) closeRef.current?.click();
  }

  return { contentRef, closeRef, handlePointerDown, handlePointerMove, handlePointerUp };
}
