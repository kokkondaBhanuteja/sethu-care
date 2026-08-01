import { useParams } from "react-router";

import { ProductDetailScreen } from "../features/products/ProductDetailScreen";

/** Route target for `/products/:productId`. Desktop-only, like `ProductsPage`. */
export default function ProductDetailPage() {
  const { productId = "" } = useParams();
  return <ProductDetailScreen productId={productId} />;
}
