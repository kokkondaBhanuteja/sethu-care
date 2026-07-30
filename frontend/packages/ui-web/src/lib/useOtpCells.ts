import { useEffect, useRef } from "react";
import type { ChangeEvent, ClipboardEvent, KeyboardEvent } from "react";

// The interaction rules behind a row of one-character code cells, separated from the markup because
// this — not the styling — is where this component is subtle. Both fixes below were real bugs.

const NON_DIGITS = /\D/g;

export interface OtpCellsOptions {
  value: string;
  length: number;
  onChange: (next: string) => void;
  // Explicit `| undefined` because the package compiles with exactOptionalPropertyTypes: the
  // component forwards its own optional props straight through, and that passes an actual
  // `undefined` rather than omitting the key.
  onComplete?: ((code: string) => void) | undefined;
  /** Changing this returns focus to the first cell — what a rejected code should do. */
  focusToken?: number | undefined;
}

export interface OtpCellsApi {
  /** Exactly `length` entries, each the digit at that position or "". Never has a gap. */
  characters: string[];
  registerCell: (index: number) => (element: HTMLInputElement | null) => void;
  handleChange: (index: number, event: ChangeEvent<HTMLInputElement>) => void;
  handleKeyDown: (index: number, event: KeyboardEvent<HTMLInputElement>) => void;
  handlePaste: (event: ClipboardEvent<HTMLInputElement>) => void;
  handleFocus: (index: number, event: { target: HTMLInputElement }) => void;
}

export function useOtpCells({
  value,
  length,
  onChange,
  onComplete,
  focusToken,
}: OtpCellsOptions): OtpCellsApi {
  const cellRefs = useRef<(HTMLInputElement | null)[]>([]);

  // The committed code, updated synchronously by `commit`.
  //
  // FIX 1. Auto-advance moves focus in the same tick as the keystroke, before React has re-rendered
  // with the new `value`. So `handleFocus` cannot read the `value` prop: it would still hold the
  // pre-keystroke string, decide the newly focused cell is past the end, and bounce focus back one
  // cell — which silently swallowed every second digit.
  const committedRef = useRef(value);
  useEffect(() => {
    committedRef.current = value;
  }, [value]);

  useEffect(() => {
    if (focusToken === undefined) return;
    cellRefs.current[0]?.focus();
  }, [focusToken]);

  function focusCell(index: number): void {
    cellRefs.current[Math.min(Math.max(index, 0), length - 1)]?.focus();
  }

  function commit(next: string): void {
    const trimmed = next.slice(0, length);
    committedRef.current = trimmed;
    onChange(trimmed);
    if (trimmed.length === length) onComplete?.(trimmed);
  }

  const characters = Array.from({ length }, (_unused, index) => value[index] ?? "");

  return {
    characters,

    registerCell: (index) => (element) => {
      cellRefs.current[index] = element;
    },

    handleChange: (index, event) => {
      const typed = event.target.value.replace(NON_DIGITS, "");
      if (typed.length === 0) return;

      const next = [...characters];
      next[index] = typed.slice(-1);
      commit(next.join(""));
      focusCell(index + 1);
    },

    handleKeyDown: (index, event) => {
      if (event.key === "Backspace") {
        event.preventDefault();
        // FIX 2. Deletes to the END, not just this cell. The row only ever holds a gapless prefix
        // (handleFocus keeps that invariant), so blanking one cell and re-joining would shift every
        // later digit up one and the next keystroke would overwrite a neighbour.
        const committed = committedRef.current;
        const target = committed[index] ? index : Math.max(index - 1, 0);
        commit(committed.slice(0, target));
        focusCell(target);
        return;
      }
      if (event.key === "ArrowLeft") focusCell(index - 1);
      if (event.key === "ArrowRight") focusCell(index + 1);
    },

    handlePaste: (event) => {
      event.preventDefault();
      const pasted = event.clipboardData.getData("text").replace(NON_DIGITS, "").slice(0, length);
      if (!pasted) return;
      commit(pasted);
      focusCell(pasted.length);
    },

    // Clicking a cell past the filled region would leave a hole; send it to the first empty one
    // instead. Reads the ref, not the prop — see FIX 1.
    handleFocus: (index, event) => {
      if (index > committedRef.current.length) focusCell(committedRef.current.length);
      else event.target.select();
    },
  };
}
