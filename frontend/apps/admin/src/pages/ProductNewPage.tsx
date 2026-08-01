import { ProductDetailScreen } from "../features/products/ProductDetailScreen";

/** Route target for `/products/new`. Desktop-only, like `ProductsPage`. */
export default function ProductNewPage() {
  return <ProductDetailScreen productId={null} />;
}
