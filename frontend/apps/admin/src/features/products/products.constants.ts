export const PRODUCT_QUERY_KEYS = {
  list: ["products"] as const,
  detail: (productId: string) => ["products", productId] as const,
  stock: (productId: string) => ["products", productId, "stock"] as const,
  categories: ["products", "categories"] as const,
};
