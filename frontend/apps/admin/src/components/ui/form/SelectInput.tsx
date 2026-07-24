import { useId } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@sethu/ui-web";

import { Field, fieldDescribedBy } from "./Field";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectInputProps {
  label: string;
  options: readonly SelectOption[];
  /** Shown as the trigger's resting text when nothing is chosen yet. */
  placeholder?: string;
  value: string;
  onValueChange: (value: string) => void;
  required?: boolean;
  error?: string;
  hint?: string;
  labelStyle?: "ops" | "plain";
  disabled?: boolean;
  id?: string;
  className?: string;
}

// Radix forbids a Select.Item whose value is the empty string, but the filter vocabularies
// legitimately use "" for their "All …" option. Map "" ↔ this sentinel for the item and the root
// value ONLY when such an option exists — otherwise "" means "nothing chosen", and the root must
// keep it so Radix shows the placeholder.
const EMPTY_VALUE = "__select_empty__";
const toItemValue = (value: string) => (value === "" ? EMPTY_VALUE : value);
const fromItemValue = (value: string) => (value === EMPTY_VALUE ? "" : value);

/**
 * The design-system select — the custom Radix dropdown from `@sethu/ui-web`, NOT a native
 * `<select>`, so the open list is the app's own styled surface (matching every other menu) rather
 * than the OS control. Sits in a `Field` for its label/hint/error, and shares the borderless inset
 * fill of the admin form language. Radix keeps it keyboard- and screen-reader-complete.
 */
export function SelectInput({
  label,
  options,
  placeholder,
  value,
  onValueChange,
  required = false,
  error,
  hint,
  labelStyle = "ops",
  disabled = false,
  id,
  className,
}: SelectInputProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  const hasEmptyOption = options.some((option) => option.value === "");
  // Show the "All …" option when value is "" and one exists; otherwise "" leaves Radix on its
  // placeholder.
  const rootValue = value === "" && hasEmptyOption ? EMPTY_VALUE : value;

  return (
    <Field
      label={label}
      htmlFor={fieldId}
      required={required}
      {...(error ? { error } : {})}
      {...(hint ? { hint } : {})}
      labelStyle={labelStyle}
    >
      <Select
        value={rootValue}
        onValueChange={(next) => onValueChange(fromItemValue(next))}
        disabled={disabled}
      >
        <SelectTrigger
          id={fieldId}
          fill="inset"
          invalid={Boolean(error)}
          aria-required={required || undefined}
          aria-describedby={fieldDescribedBy(fieldId, {
            hasHint: Boolean(hint),
            hasError: Boolean(error),
          })}
          className={className}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem
              key={option.value}
              value={toItemValue(option.value)}
              disabled={option.disabled}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
