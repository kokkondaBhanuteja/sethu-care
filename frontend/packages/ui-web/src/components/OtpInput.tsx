import { useId } from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/cn";
import { useOtpCells } from "../lib/useOtpCells";

// The one code-entry field. Two consumers already — the customer's sign-in OTP and the technician's
// start code — with the console's two-factor and device passcode to follow, which is why it lives
// here rather than in an app.
//
// Ported from apps/admin CodeInput: the BEM classes (.otp, .otp__cell, .otp--desktop) are
// re-expressed as token utilities, and the interaction rules move to useOtpCells, where the two
// focus fixes that make this component non-obvious are documented.

export const otpRowVariants = cva("flex gap-2", {
  variants: {
    // `desktop` bleeds 8px either side so six of the wider cells still fit one row.
    size: { mobile: "", desktop: "-mx-2", compact: "" },
    dimmed: { true: "opacity-50", false: "" },
  },
  defaultVariants: { size: "mobile", dimmed: false },
});

export const otpCellVariants = cva(
  "flex items-center justify-center rounded-full border bg-inset text-center font-mono " +
    "text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 " +
    "focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none " +
    "disabled:opacity-50",
  {
    variants: {
      size: {
        // Every size clears the 44px touch floor.
        mobile: "h-14 w-12 flex-1 text-lg",
        desktop: "h-15 w-14 flex-none text-2xl",
        // Deliberately smaller than a login code: a device passcode must not look like one.
        compact: "h-12 w-11 flex-1 text-base",
      },
      invalid: { true: "border-danger-fg", false: "border-border-strong" },
    },
    defaultVariants: { size: "mobile", invalid: false },
  },
);

export type OtpInputSize = NonNullable<VariantProps<typeof otpCellVariants>["size"]>;

// Every optional prop spells `| undefined` explicitly. The package compiles with
// exactOptionalPropertyTypes, under which a plain `foo?: T` REFUSES an explicit `undefined` — and
// forwarding an own optional prop down (`onComplete={props.onComplete}`) passes exactly that. Since
// wrapping this field is the normal case (a form component around it, a controlled test harness),
// the permissive form belongs here rather than in every caller.
export interface OtpInputProps {
  value: string;
  onChange: (next: string) => void;
  /** Fired once the last cell is filled, so the form can submit without waiting for a tap. */
  onComplete?: ((code: string) => void) | undefined;
  length: number;
  /** Group label for assistive tech; each cell announces its position within it. */
  label: string;
  size?: OtpInputSize | undefined;
  invalid?: boolean | undefined;
  disabled?: boolean | undefined;
  /** An expired code is greyed rather than cleared — the digits are dead, not wrong. */
  dimmed?: boolean | undefined;
  /** Masks entry as dots. A passcode is a secret; an OTP is not. */
  masked?: boolean | undefined;
  /** Changing this returns focus to the first cell — what a rejected code should do. */
  focusToken?: number | undefined;
  className?: string | undefined;
  /** Reaches the individual cells, for a consumer that needs to tune one row. */
  cellClassName?: string | undefined;
}

/**
 * A row of single-character inputs: auto-advance, backspace retreat, paste distributed across the
 * row, and SMS one-time-code autofill.
 *
 * `inputMode="numeric"` gets the numeric keypad, and `autocomplete="one-time-code"` is what lets iOS
 * and Android offer the code straight from the SMS — the difference between typing six digits and
 * tapping once, on the screen standing between a customer and their first booking.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length,
  label,
  size = "mobile",
  invalid = false,
  disabled = false,
  dimmed = false,
  masked = false,
  focusToken,
  className,
  cellClassName,
}: OtpInputProps) {
  const groupId = useId();
  const cells = useOtpCells({ value, length, onChange, onComplete, focusToken });

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(otpRowVariants({ size, dimmed }), className)}
    >
      {cells.characters.map((character, index) => (
        <input
          key={`${groupId}-${index}`}
          ref={cells.registerCell(index)}
          className={cn(otpCellVariants({ size, invalid }), cellClassName)}
          type={masked ? "password" : "text"}
          inputMode="numeric"
          autoComplete={masked ? "off" : "one-time-code"}
          maxLength={1}
          value={character}
          disabled={disabled}
          aria-label={`${label} ${index + 1}`}
          aria-invalid={invalid || undefined}
          onFocus={(event) => cells.handleFocus(index, event)}
          onChange={(event) => cells.handleChange(index, event)}
          onKeyDown={(event) => cells.handleKeyDown(index, event)}
          onPaste={cells.handlePaste}
        />
      ))}
    </div>
  );
}
