import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { OtpInput } from "./OtpInput";

// This component sits on the screen between a customer and their first booking, and its bugs are
// the kind that look like the app is broken rather than like a bug: a digit that vanishes, a
// backspace that scrambles what you already typed. Both were real, both are covered here.
//
// Tested through a controlled wrapper rather than a static `value`, because every interesting
// behaviour is about what happens to focus in the tick BETWEEN a keystroke and the re-render.

function ControlledOtp({
  length = 4,
  onComplete,
  initial = "",
}: {
  length?: number;
  onComplete?: (code: string) => void;
  initial?: string;
}) {
  const [code, setCode] = useState(initial);
  return (
    <OtpInput
      value={code}
      onChange={setCode}
      onComplete={onComplete}
      length={length}
      label="Verification code"
    />
  );
}

function cells(): HTMLInputElement[] {
  return screen.getAllByRole("textbox") as HTMLInputElement[];
}

/** Indexed access under noUncheckedIndexedAccess. A missing cell is a test bug, so it throws. */
function cell(index: number): HTMLInputElement {
  const found = cells()[index];
  if (!found) throw new Error(`expected a code cell at index ${index}`);
  return found;
}

describe("OtpInput", () => {
  it("exposes a labelled group and one labelled cell per digit", () => {
    render(<ControlledOtp length={4} />);
    expect(screen.getByRole("group", { name: "Verification code" })).toBeInTheDocument();
    expect(cells()).toHaveLength(4);
    expect(screen.getByLabelText("Verification code 1")).toBeInTheDocument();
    expect(screen.getByLabelText("Verification code 4")).toBeInTheDocument();
  });

  it("carries the attributes that make SMS autofill and the numeric keypad work", () => {
    render(<ControlledOtp />);
    // Without these two the customer gets a full keyboard and has to read the code out of their
    // notification shade instead of tapping it once.
    for (const digitCell of cells()) {
      expect(digitCell).toHaveAttribute("inputmode", "numeric");
      expect(digitCell).toHaveAttribute("autocomplete", "one-time-code");
    }
  });

  // FIX 1. Auto-advance moves focus before React re-renders, so a guard reading the `value` prop
  // saw the pre-keystroke string, judged the new cell "past the end", and bounced focus back —
  // swallowing every second digit. Typing four digits must yield four digits.
  it("keeps every digit while auto-advancing", async () => {
    render(<ControlledOtp length={4} />);
    await userEvent.click(cell(0));
    await userEvent.keyboard("1234");

    expect(cells().map((cell) => cell.value)).toEqual(["1", "2", "3", "4"]);
  });

  // FIX 2. Backspace deletes to the END. Blanking one cell in place would shift later digits up and
  // the next keystroke would overwrite a neighbour.
  it("backspace clears from the caret to the end, not just one cell", async () => {
    render(<ControlledOtp length={4} initial="1234" />);
    await userEvent.click(cell(1));
    await userEvent.keyboard("{Backspace}");

    expect(cells().map((cell) => cell.value)).toEqual(["1", "", "", ""]);
  });

  it("distributes a pasted code across the cells and ignores its punctuation", async () => {
    render(<ControlledOtp length={4} />);
    await userEvent.click(cell(0));
    // Codes get pasted straight out of an SMS, spaces and all.
    await userEvent.paste("12 34");

    expect(cells().map((cell) => cell.value)).toEqual(["1", "2", "3", "4"]);
  });

  it("refuses non-digits", async () => {
    render(<ControlledOtp length={4} />);
    await userEvent.click(cell(0));
    await userEvent.keyboard("ab1");

    expect(cells().map((cell) => cell.value)).toEqual(["1", "", "", ""]);
  });

  it("fires onComplete once the last cell is filled", async () => {
    const onComplete = vi.fn();
    render(<ControlledOtp length={4} onComplete={onComplete} />);
    await userEvent.click(cell(0));
    await userEvent.keyboard("123");
    expect(onComplete).not.toHaveBeenCalled();

    await userEvent.keyboard("4");
    expect(onComplete).toHaveBeenCalledExactlyOnceWith("1234");
  });

  // Clicking past the filled region would leave a hole, and the whole backspace invariant depends
  // on the row holding a gapless prefix.
  it("sends a click past the filled region to the first empty cell", async () => {
    render(<ControlledOtp length={6} initial="12" />);
    await userEvent.click(cell(5));

    expect(cell(2)).toHaveFocus();
  });
});
