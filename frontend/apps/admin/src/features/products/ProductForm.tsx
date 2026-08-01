import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Panel } from "../../components/ui/Panel";
import { SelectInput } from "../../components/ui/form/SelectInput";
import { Switch } from "../../components/ui/form/Switch";
import { TextArea } from "../../components/ui/form/TextArea";
import { TextInput } from "../../components/ui/form/TextInput";
import type { Category, ProductFormValues, UpdateProductInput } from "./products.types";

export interface ProductFormProps {
  mode: "create" | "edit";
  categories: readonly Category[];
  initialValues: ProductFormValues;
  /** Ignored in create mode — a new product cannot be sellable yet (products.api.map.ts's
   *  CreateProductRequest has no such field; the trigger would refuse it anyway with no image). */
  initialIsSellable: boolean;
  /** True once at least one photo exists — what makes the Sellable switch usable at all. */
  hasImage: boolean;
  isSaving: boolean;
  onCreate: (values: ProductFormValues) => void;
  onUpdate: (values: UpdateProductInput) => void;
}

/**
 * Create and edit share this one form: the fields are identical except category (fixed once
 * created — there is no re-categorise operation in this slice) and Sellable (meaningless before a
 * product exists at all, since flipping it in the same request that creates the row can never
 * succeed — no product_images row can reference a model that does not exist yet).
 */
export function ProductForm({
  mode,
  categories,
  initialValues,
  initialIsSellable,
  hasImage,
  isSaving,
  onCreate,
  onUpdate,
}: ProductFormProps) {
  const { t } = useTranslation("adminProducts");
  const [values, setValues] = useState(initialValues);
  const [isSellable, setIsSellable] = useState(initialIsSellable);

  const isValid =
    values.categoryId.trim().length > 0 &&
    values.brand.trim().length > 0 &&
    values.model.trim().length > 0 &&
    values.listPrice.trim().length > 0;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isValid) return;
    if (mode === "create") onCreate(values);
    else onUpdate({ ...values, isSellable });
  };

  return (
    <Panel title={mode === "create" ? t("form.newTitle") : t("form.editTitle")}>
      <form className="flex flex-col gap-s4" onSubmit={handleSubmit}>
        {mode === "create" ? (
          <SelectInput
            label={t("form.category")}
            placeholder={t("form.categoryPlaceholder")}
            value={values.categoryId}
            onValueChange={(categoryId) => setValues((current) => ({ ...current, categoryId }))}
            options={categories.map((category) => ({ value: category.id, label: category.name }))}
            required
          />
        ) : null}

        <div className="grid grid-cols-2 gap-s3">
          <TextInput
            label={t("form.brand")}
            value={values.brand}
            onChange={(event) =>
              setValues((current) => ({ ...current, brand: event.target.value }))
            }
            required
          />
          <TextInput
            label={t("form.model")}
            value={values.model}
            onChange={(event) =>
              setValues((current) => ({ ...current, model: event.target.value }))
            }
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-s3">
          <TextInput
            label={t("form.listPrice")}
            inputMode="decimal"
            value={values.listPrice}
            onChange={(event) =>
              setValues((current) => ({ ...current, listPrice: event.target.value }))
            }
            required
          />
          <TextInput
            label={t("form.warrantyMonths")}
            type="number"
            min={0}
            value={values.warrantyMonths}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                warrantyMonths: Number(event.target.value) || 0,
              }))
            }
          />
        </div>

        <TextArea
          label={t("form.description")}
          value={values.description}
          onChange={(event) =>
            setValues((current) => ({ ...current, description: event.target.value }))
          }
        />

        {mode === "edit" ? (
          <Switch
            checked={isSellable}
            onCheckedChange={setIsSellable}
            label={t("form.sellable")}
            description={hasImage || isSellable ? undefined : t("form.sellableHint")}
            disabled={!hasImage && !isSellable}
          />
        ) : null}

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="section"
            isLoading={isSaving}
            disabled={!isValid}
          >
            {mode === "create" ? t("form.create") : t("form.save")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
