import type { CartLine, OrderPayment } from "./cart.types";

// POST-MAPPER fixtures, imported by stories only — same rule ../store/store.fixtures.ts follows.

const WASHING_MACHINE_URL = "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1";
const REFRIGERATOR_URL = "https://images.unsplash.com/photo-1722649939430-9f615b049e7c";

export const cartLines: CartLine[] = [
  {
    productId: "prod-washer",
    brand: "Whirlpool",
    model: "FreshCare 7kg",
    imageUrl: WASHING_MACHINE_URL,
    unitPricePaise: 2599900,
    quantity: 1,
  },
  {
    productId: "prod-fridge",
    brand: "LG",
    model: "InverterCool 260L",
    imageUrl: REFRIGERATOR_URL,
    unitPricePaise: 3199900,
    quantity: 2,
  },
];

export const singleCartLine: CartLine[] = [cartLines[0]!];

/** A line with no photo — AspectImage's tinted placeholder, mirroring store.fixtures.ts's own. */
export const noImageCartLine: CartLine = {
  ...cartLines[1]!,
  productId: "prod-no-image",
  imageUrl: null,
};

export const pendingPayment: OrderPayment = {
  reference: "SP0e24b978aec44de0bcf44b47c6093f4f",
  amount: "31998.00",
  isPaid: false,
  paymentLink:
    "upi://pay?pa=sethucare%40upi&pn=SETHU-CARE&am=31998.00&cu=INR&tn=SETHU-CARE+order+payment&tr=SP0e24b978aec44de0bcf44b47c6093f4f",
};

export const hostedLinkPayment: OrderPayment = {
  ...pendingPayment,
  paymentLink: "https://rzp.io/l/example-order-link",
};

export const paidPayment: OrderPayment = {
  ...pendingPayment,
  isPaid: true,
  paymentLink: "",
};
