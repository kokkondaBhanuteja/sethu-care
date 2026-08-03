package order

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/address"
	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// This file is slice C2's seam-opening (see
// docs/superpowers/specs/2026-08-01-appliance-store-design.md and 00032_product_orders.sql's
// header): the first real service this package has ever had. Before this, orders rows were
// written only by booking.Create; Checkout below is the second writer, for a purchase that has
// no booking at all.

var (
	// ErrEmptyCart means the checkout request named no lines — there is nothing to buy.
	ErrEmptyCart = errors.New("order: cart is empty")
	// ErrInvalidQuantity mirrors booking.ErrInvalidQuantity for a cart line.
	ErrInvalidQuantity = errors.New("order: quantity must be at least 1")
	// ErrProductNotFound is order's own name for "no such sellable product" — translated from
	// catalog.ErrProductModelNotFound so this package's callers never have to import catalog's
	// error type to handle it.
	ErrProductNotFound = errors.New("order: product not found")
	// ErrInsufficientStock means fewer units are available than the line asked for, checked
	// against catalog.ProductModel.AvailableUnits AT THE MOMENT of checkout.
	//
	// THIS IS A CHECK, NOT A RESERVATION — deliberately. Claiming a specific serial number is
	// C3's job, done at payment capture inside one transaction with the stamp of ownership and
	// warranty. Reserving a unit here would mean either holding a lock across the entire time the
	// customer takes to pay (an unbounded transaction, or a second "reserved" bit that itself
	// needs a timeout and a cron to release it — a whole seam of its own) or inventing a
	// half-claimed state product_units has no room for today. So stock CAN run out between this
	// check and the moment payment actually captures — a real customer race, not a bug — and C3
	// handles it by failing the claim loudly and refunding rather than ever selling one serial
	// twice. See internal/catalog's CountAvailableUnits doc for why availability is always a live
	// count, never a counter that could be decremented (and so "reserved") in the first place.
	ErrInsufficientStock = errors.New("order: not enough stock available")
	// ErrOrderNotFound is returned when a read names an order that does not exist.
	ErrOrderNotFound = errors.New("order: not found")
	// ErrAddressRequired means checkout named no delivery address at all. Required on every
	// product order — see 00037_order_delivery_address.sql's own doc for why: without one
	// captured here, C3's fulfilment consumer has nothing but a customer's DEFAULT saved
	// address to fall back to, and a first-time buyer with no saved address gets no delivery
	// booking at all. A physical good needs somewhere to be delivered before payment is taken,
	// the same way a booking already requires an address up front.
	ErrAddressRequired = errors.New("order: delivery address is required")
	// ErrAddressNotOwned means the named delivery address exists but belongs to someone other
	// than the customer checking out (or does not exist at all — see address.ErrAddressNotFound's
	// own doc for why those two are deliberately indistinguishable from here). A customer must
	// never be able to have their appliance delivered to an address that is not theirs.
	ErrAddressNotOwned = errors.New("order: delivery address does not belong to this customer")
)

// Line is one product and quantity in a checkout request.
type Line struct {
	ProductModelID uuid.UUID
	Quantity       int32
}

// CheckoutInput is a customer's cart at the moment they pay.
type CheckoutInput struct {
	CustomerID uuid.UUID
	Lines      []Line
	// DeliveryAddressID is where the appliance goes — captured HERE, at checkout, rather than
	// left for C3's fulfilment consumer to guess at from the customer's saved addresses (see
	// ErrAddressRequired's doc). Must belong to CustomerID; verified against address.Service
	// before the order is ever written, never trusted from the request alone.
	DeliveryAddressID uuid.UUID
}

// OrderLine is one priced line of a placed order — the frozen price the customer actually
// agreed to, never re-read from the catalogue afterwards.
type OrderLine struct {
	ProductModelID uuid.UUID
	Quantity       int32
	UnitPrice      money.Money
	LineTotal      money.Money
}

// Order is a purchase — SERVICE (written by booking.Create) or PRODUCT (written by Checkout
// below). Lines is populated by every exported read in this file.
type Order struct {
	ID         uuid.UUID
	CustomerID uuid.UUID
	Kind       Kind
	Status     Status
	Total      money.Money
	Lines      []OrderLine
	// DeliveryAddressID is nil for a SERVICE order (its address lives on bookings.address_id,
	// unchanged) and for any PRODUCT order placed before 00037_order_delivery_address.sql. Every
	// PRODUCT order Checkout writes from here on always sets it — see ErrAddressRequired's doc.
	DeliveryAddressID *uuid.UUID
	CreatedAt         time.Time
}

// Service is the appliance store's PURCHASE half — the seam opened for slice C2. It reads
// catalog (never storage.InTx'd together with catalog's own writes — see ErrInsufficientStock's
// doc for why that is a deliberate, acknowledged race rather than an oversight) and owns
// order_items outright. It also reads address — a plain ownership check, the same "a narrow read
// against another core is enough" precedent catalog's own read of order_items already
// establishes — to verify a checkout's delivery address actually belongs to the customer paying,
// never storage.InTx'd with anything else either (nothing to roll back, only a fact to check
// before the order commits to it).
type Service struct {
	pool      *pgxpool.Pool
	catalog   *catalog.Catalog
	addresses *address.Service
}

func NewService(pool *pgxpool.Pool, catalogService *catalog.Catalog, addressService *address.Service) *Service {
	return &Service{pool: pool, catalog: catalogService, addresses: addressService}
}

// Checkout prices a cart against the CURRENT catalogue, checks (never reserves) stock, and
// writes the order and its items in one transaction. The prices it captures on each line are
// FROZEN at this instant — a later catalogue price change never touches this order again.
func (service *Service) Checkout(ctx context.Context, in CheckoutInput) (Order, error) {
	merged := mergeLines(in.Lines)
	if len(merged) == 0 {
		return Order{}, ErrEmptyCart
	}
	for _, line := range merged {
		if line.Quantity < 1 {
			return Order{}, ErrInvalidQuantity
		}
	}

	// THE ADDRESS. Required up front — see ErrAddressRequired's doc — and verified to belong to
	// THIS customer before it ever reaches the database: address.Get is unscoped, so ownership is
	// this call's job, the same "a customer cannot check out against someone else's address"
	// guarantee mayView already gives a placed order's READ side.
	if in.DeliveryAddressID == uuid.Nil {
		return Order{}, ErrAddressRequired
	}
	deliveryAddress, err := service.addresses.Get(ctx, in.DeliveryAddressID)
	if errors.Is(err, address.ErrAddressNotFound) {
		return Order{}, ErrAddressNotOwned
	}
	if err != nil {
		return Order{}, fmt.Errorf("reading delivery address: %w", err)
	}
	if deliveryAddress.UserID != in.CustomerID {
		// Deliberately the SAME error as "no such address" (ErrAddressNotOwned, above) — a
		// customer probing address ids must not be able to tell "exists, but is not yours" apart
		// from "does not exist" from the response alone.
		return Order{}, ErrAddressNotOwned
	}

	priced, total, err := service.priceLines(ctx, merged)
	if err != nil {
		return Order{}, err
	}

	var out Order
	err = storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		orderRow, err := queries.CreateProductOrder(ctx, sqlcgen.CreateProductOrderParams{
			CustomerID: in.CustomerID, TotalPaise: total, DeliveryAddressID: &in.DeliveryAddressID,
		})
		if err != nil {
			return fmt.Errorf("creating product order: %w", err)
		}

		orderLines := make([]OrderLine, 0, len(priced))
		for _, line := range priced {
			itemRow, err := queries.CreateOrderItem(ctx, sqlcgen.CreateOrderItemParams{
				OrderID: orderRow.ID, ProductModelID: line.ProductModelID, Quantity: line.Quantity,
				UnitPricePaise: line.UnitPrice, LineTotalPaise: line.LineTotal,
			})
			if err != nil {
				return fmt.Errorf("creating order item: %w", err)
			}
			orderLines = append(orderLines, OrderLine{
				ProductModelID: itemRow.ProductModelID, Quantity: itemRow.Quantity,
				UnitPrice: itemRow.UnitPricePaise, LineTotal: itemRow.LineTotalPaise,
			})
		}

		status, err := ParseStatus(orderRow.Status)
		if err != nil {
			return err
		}
		out = Order{
			ID: orderRow.ID, CustomerID: orderRow.CustomerID, Kind: KindProduct, Status: status,
			Total: orderRow.TotalPaise, Lines: orderLines, CreatedAt: orderRow.CreatedAt.Time,
			DeliveryAddressID: orderRow.DeliveryAddressID,
		}
		return nil
	})
	if err != nil {
		return Order{}, err
	}
	return out, nil
}

// priceLines reads every line's CURRENT sellable price and available stock from catalog — a
// plain read against catalog's own pool, deliberately not inside Checkout's transaction (see
// ErrInsufficientStock's doc): there is nothing here to roll back if a later line fails, only
// prices to look up before this order commits to them.
func (service *Service) priceLines(ctx context.Context, lines []Line) ([]OrderLine, money.Money, error) {
	priced := make([]OrderLine, 0, len(lines))
	total := money.FromPaise(0)
	for _, line := range lines {
		model, err := service.catalog.GetSellableProductModel(ctx, line.ProductModelID)
		if errors.Is(err, catalog.ErrProductModelNotFound) {
			return nil, money.Money(0), ErrProductNotFound
		}
		if err != nil {
			return nil, money.Money(0), fmt.Errorf("reading product %s: %w", line.ProductModelID, err)
		}
		if model.AvailableUnits < int(line.Quantity) {
			return nil, money.Money(0), ErrInsufficientStock
		}
		lineTotal := model.ListPrice.Mul(int(line.Quantity))
		total = total.Add(lineTotal)
		priced = append(priced, OrderLine{
			ProductModelID: line.ProductModelID, Quantity: line.Quantity,
			UnitPrice: model.ListPrice, LineTotal: lineTotal,
		})
	}
	return priced, total, nil
}

// mergeLines sums quantities for a product model named twice in the same cart, so a client bug
// (or a genuinely repeated add-to-cart tap) becomes one line instead of tripping
// order_items_order_model_idx's UNIQUE(order_id, product_model_id).
func mergeLines(lines []Line) []Line {
	seen := make([]uuid.UUID, 0, len(lines))
	quantities := make(map[uuid.UUID]int32, len(lines))
	for _, line := range lines {
		if _, exists := quantities[line.ProductModelID]; !exists {
			seen = append(seen, line.ProductModelID)
		}
		quantities[line.ProductModelID] += line.Quantity
	}
	merged := make([]Line, len(seen))
	for index, productModelID := range seen {
		merged[index] = Line{ProductModelID: productModelID, Quantity: quantities[productModelID]}
	}
	return merged
}

// Get reads an order by id, for the customer who placed it (or an admin) to check status —
// the handler is what authorizes that, from Order.CustomerID; this method itself is unscoped, so
// it can also serve C3's fulfilment reads later.
func (service *Service) Get(ctx context.Context, orderID uuid.UUID) (Order, error) {
	queries := sqlcgen.New(service.pool)

	row, err := queries.GetOrder(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Order{}, ErrOrderNotFound
	}
	if err != nil {
		return Order{}, fmt.Errorf("reading order: %w", err)
	}
	kind, err := ParseKind(row.Kind)
	if err != nil {
		return Order{}, err
	}
	status, err := ParseStatus(row.Status)
	if err != nil {
		return Order{}, err
	}

	itemRows, err := queries.ListOrderItems(ctx, orderID)
	if err != nil {
		return Order{}, fmt.Errorf("listing order items: %w", err)
	}
	lines := make([]OrderLine, len(itemRows))
	for index, itemRow := range itemRows {
		lines[index] = OrderLine{
			ProductModelID: itemRow.ProductModelID, Quantity: itemRow.Quantity,
			UnitPrice: itemRow.UnitPricePaise, LineTotal: itemRow.LineTotalPaise,
		}
	}
	return Order{
		ID: row.ID, CustomerID: row.CustomerID, Kind: kind, Status: status,
		Total: row.TotalPaise, Lines: lines, CreatedAt: row.CreatedAt.Time,
		DeliveryAddressID: row.DeliveryAddressID,
	}, nil
}
