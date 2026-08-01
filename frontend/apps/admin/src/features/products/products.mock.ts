import { mockRead, mockWrite } from "../../mocks/mockTransport";
import type {
  AdminProduct,
  Category,
  ProductFormValues,
  StockUnit,
  UpdateProductInput,
  UploadSignature,
} from "./products.types";

// A mutable in-memory store, mirroring customers.mock.ts's own pattern: seeded once, so a create
// or a stock receipt survives the invalidation refetch the mutation triggers, and dies with a full
// reload — a mock behaving like the real endpoint, not a frozen snapshot.

const CATEGORY_FIXTURES: readonly Category[] = [
  { id: "cat-appliances", name: "Appliances" },
  { id: "cat-kitchen", name: "Kitchen" },
];

let products: AdminProduct[] = [
  {
    id: "prod-washer",
    categoryId: "cat-appliances",
    brand: "Whirlpool",
    model: "FreshCare 7kg",
    warrantyMonths: 24,
    listPricePaise: 2599900,
    description: "Front-load washing machine with steam wash.",
    isSellable: true,
    images: [
      {
        id: "img-washer-1",
        url: "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1",
        sortOrder: 0,
      },
    ],
    availableUnits: 4,
    totalUnits: 6,
  },
  {
    id: "prod-fridge-draft",
    categoryId: "cat-appliances",
    brand: "LG",
    model: "InverterCool 260L",
    warrantyMonths: 12,
    listPricePaise: 3199900,
    description: "Double-door frost-free refrigerator.",
    isSellable: false,
    images: [],
    availableUnits: 0,
    totalUnits: 0,
  },
];

const stockByProduct: Record<string, StockUnit[]> = {
  "prod-washer": [
    {
      id: "unit-1",
      serialNumber: "SN-00001",
      sold: false,
      ownerUserId: null,
      soldAt: null,
      warrantyExpiresAt: null,
    },
    {
      id: "unit-2",
      serialNumber: "SN-00002",
      sold: false,
      ownerUserId: null,
      soldAt: null,
      warrantyExpiresAt: null,
    },
  ],
};

export async function fetchProductsMock(signal?: AbortSignal): Promise<readonly AdminProduct[]> {
  return mockRead(() => products, { ...(signal ? { signal } : {}), emptyValue: [] });
}

export async function fetchProductMock(
  productId: string,
  signal?: AbortSignal,
): Promise<AdminProduct> {
  return mockRead(
    () => {
      const product = products.find((entry) => entry.id === productId);
      if (!product) throw new Error(`mock: no product ${productId}`);
      return product;
    },
    { ...(signal ? { signal } : {}) },
  );
}

export async function fetchCategoriesMock(signal?: AbortSignal): Promise<readonly Category[]> {
  return mockRead(() => CATEGORY_FIXTURES, { ...(signal ? { signal } : {}), emptyValue: [] });
}

export async function createProductMock(values: ProductFormValues): Promise<AdminProduct> {
  return mockWrite(() => {
    const created: AdminProduct = {
      id: `prod-${crypto.randomUUID().slice(0, 8)}`,
      categoryId: values.categoryId,
      brand: values.brand,
      model: values.model,
      warrantyMonths: values.warrantyMonths,
      listPricePaise: Math.round(Number(values.listPrice) * 100) || 0,
      description: values.description,
      isSellable: false,
      images: [],
      availableUnits: 0,
      totalUnits: 0,
    };
    products = [created, ...products];
    return created;
  });
}

export async function updateProductMock(
  productId: string,
  values: UpdateProductInput,
): Promise<AdminProduct> {
  return mockWrite(() => {
    const existing = products.find((entry) => entry.id === productId);
    if (!existing) throw new Error(`mock: no product ${productId}`);
    if (values.isSellable && existing.images.length === 0) {
      throw new Error("mock: cannot mark sellable with no image");
    }
    const updated: AdminProduct = {
      ...existing,
      brand: values.brand,
      model: values.model,
      warrantyMonths: values.warrantyMonths,
      listPricePaise: Math.round(Number(values.listPrice) * 100) || 0,
      description: values.description,
      isSellable: values.isSellable,
    };
    products = products.map((entry) => (entry.id === productId ? updated : entry));
    return updated;
  });
}

export async function signProductImageUploadMock(): Promise<UploadSignature> {
  return mockWrite(() => ({
    cloudName: "demo-cloud",
    apiKey: "demo-key",
    timestamp: Math.floor(Date.now() / 1000),
    folder: "sethu-care/products/mock",
    signature: "mock-signature",
  }));
}

export async function recordProductImageMock(productId: string): Promise<AdminProduct> {
  return mockWrite(() => {
    const existing = products.find((entry) => entry.id === productId);
    if (!existing) throw new Error(`mock: no product ${productId}`);
    const nextSortOrder = existing.images.length;
    const updated: AdminProduct = {
      ...existing,
      images: [
        ...existing.images,
        {
          id: `img-${crypto.randomUUID().slice(0, 8)}`,
          url: "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1",
          sortOrder: nextSortOrder,
        },
      ],
    };
    products = products.map((entry) => (entry.id === productId ? updated : entry));
    return updated;
  });
}

export async function fetchStockMock(
  productId: string,
  signal?: AbortSignal,
): Promise<readonly StockUnit[]> {
  return mockRead(() => stockByProduct[productId] ?? [], {
    ...(signal ? { signal } : {}),
    emptyValue: [],
  });
}

export async function receiveStockMock(
  productId: string,
  serialNumbers: readonly string[],
): Promise<readonly StockUnit[]> {
  return mockWrite(() => {
    const existingSerials = new Set(
      Object.values(stockByProduct)
        .flat()
        .map((unit) => unit.serialNumber),
    );
    for (const serial of serialNumbers) {
      if (existingSerials.has(serial)) throw new Error(`mock: serial ${serial} already exists`);
    }

    const created: StockUnit[] = serialNumbers.map((serialNumber) => ({
      id: `unit-${crypto.randomUUID().slice(0, 8)}`,
      serialNumber,
      sold: false,
      ownerUserId: null,
      soldAt: null,
      warrantyExpiresAt: null,
    }));
    stockByProduct[productId] = [...(stockByProduct[productId] ?? []), ...created];

    const product = products.find((entry) => entry.id === productId);
    if (product) {
      const available = stockByProduct[productId]?.filter((unit) => !unit.sold).length ?? 0;
      const total = stockByProduct[productId]?.length ?? 0;
      products = products.map((entry) =>
        entry.id === productId ? { ...entry, availableUnits: available, totalUnits: total } : entry,
      );
    }
    return created;
  });
}
