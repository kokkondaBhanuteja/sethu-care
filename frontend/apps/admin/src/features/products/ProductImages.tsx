import { useRef } from "react";
import { ImageOff, Upload } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Panel } from "../../components/ui/Panel";
import type { ProductImage } from "./products.types";

export interface ProductImagesProps {
  images: readonly ProductImage[];
  isUploading: boolean;
  onUpload: (file: File) => void;
}

/**
 * The image gallery + upload button. Mirrors the technician work-photo flow
 * (internal/httpapi/photos.go) exactly, but for a product instead of a booking: this component
 * never touches Cloudinary itself — `useProduct`'s `uploadImage` does the sign → PUT → record
 * round trip and this just triggers the file picker and shows what came back.
 *
 * No delete affordance in this slice — removing the last photo of an already-sellable product
 * would leave it in a state the database's own trigger
 * (00031_product_catalogue_and_images.sql) never anticipated a handler creating.
 */
export function ProductImages({ images, isUploading, onUpload }: ProductImagesProps) {
  const { t } = useTranslation("adminProducts");
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <Panel
      title={t("images.title")}
      headerActions={
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onUpload(file);
              event.target.value = "";
            }}
          />
          <Button
            variant="outline"
            size="inline"
            iconStart={Upload}
            isLoading={isUploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {isUploading ? t("images.uploading") : t("images.upload")}
          </Button>
        </>
      }
    >
      {images.length === 0 ? (
        <p className="flex items-center gap-2 text-caption text-text-2">
          <ImageOff className="size-4" aria-hidden="true" />
          {t("images.empty")}
        </p>
      ) : (
        <ul className="grid grid-cols-4 gap-s3">
          {images.map((image) => (
            <li
              key={image.id}
              className="aspect-square overflow-hidden rounded-md border border-border"
            >
              <img src={image.url} alt="" className="size-full object-cover" />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
