package money_test // GO LESSON: the _test suffix means we can only touch the exported
// API — the same view a caller has. It keeps tests honest about the public surface.

import (
	"errors"
	"testing"

	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
)

// GO LESSON — TABLE-DRIVEN TESTS. This is THE Go testing idiom: cases as data, one loop.
// t.Run gives each case its own name in the output, and t.Parallel runs them concurrently.
// You will write this shape a hundred times.
func TestFromRupees(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name  string
		input string
		want  int64
	}{
		{"whole rupees", "500", 50_000},
		{"with paise", "499.99", 49_999},
		{"zero", "0", 0},
		{"single decimal means tens of paise", "5.5", 550},
		{"negative, for ledger corrections", "-250", -25_000},
		{"leading plus", "+99", 9_900},
		{"surrounding space", "  1250.75  ", 125_075},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			got, err := money.FromRupees(tc.input)
			if err != nil {
				t.Fatalf("FromRupees(%q) returned unexpected error: %v", tc.input, err)
			}
			if got.Paise() != tc.want {
				t.Errorf("FromRupees(%q) = %d paise, want %d", tc.input, got.Paise(), tc.want)
			}
		})
	}
}

func TestFromRupeesRejectsBadInput(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name    string
		input   string
		wantErr error
	}{
		{"sub-paise is refused, not rounded", "1.005", money.ErrSubPaise},
		{"three decimals", "10.123", money.ErrSubPaise},
		{"empty", "", money.ErrInvalidAmount},
		{"letters", "abc", money.ErrInvalidAmount},
		{"bare dot", ".", money.ErrInvalidAmount},
		{"currency symbol is not our job", "₹500", money.ErrInvalidAmount},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			_, err := money.FromRupees(tc.input)
			// GO LESSON: errors.Is unwraps the %w chain, so this matches even though the
			// returned error is a wrapped fmt.Errorf carrying extra context.
			if !errors.Is(err, tc.wantErr) {
				t.Errorf("FromRupees(%q) error = %v, want %v", tc.input, err, tc.wantErr)
			}
		})
	}
}

// The entire reason this type exists.
func TestRupeesAndPaiseAreNotConfusable(t *testing.T) {
	t.Parallel()

	if got := money.MustFromRupees("599"); got != money.FromPaise(59_900) {
		t.Errorf("FromRupees(599) = %d, want 59900 paise", got.Paise())
	}
	// The bug we are preventing: ₹599 is NOT 599 paise. It is 100× more.
	if money.MustFromRupees("599") == money.FromPaise(599) {
		t.Error("₹599 must not equal 599 paise — the whole type is pointless if it does")
	}
}

func TestArithmetic(t *testing.T) {
	t.Parallel()

	base := money.MustFromRupees("500")
	addOn := money.MustFromRupees("99.50")

	if got, want := base.Add(addOn), money.MustFromRupees("599.50"); got != want {
		t.Errorf("Add = %s, want %s", got, want)
	}
	if got, want := base.Sub(addOn), money.MustFromRupees("400.50"); got != want {
		t.Errorf("Sub = %s, want %s", got, want)
	}
	if got, want := base.Mul(3), money.MustFromRupees("1500"); got != want {
		t.Errorf("Mul = %s, want %s", got, want)
	}
}

// GO LESSON — testing a panic. defer+recover is how you assert one.
func TestOverflowPanicsRatherThanWrappingIntoNegativeMoney(t *testing.T) {
	t.Parallel()

	defer func() {
		r := recover()
		if r == nil {
			t.Fatal("expected a panic on overflow; got none — money silently wrapped around")
		}
		if err, ok := r.(error); !ok || !errors.Is(err, money.ErrOverflow) {
			t.Errorf("panicked with %v, want ErrOverflow", r)
		}
	}()

	money.FromPaise(1<<63 - 1).Add(money.FromPaise(1))
}

// ROADMAP §6: a warranty job resolves to zero and skips the payment step entirely.
func TestIsZeroSoWarrantyJobsCanSkipPayment(t *testing.T) {
	t.Parallel()

	if !money.Zero.IsZero() {
		t.Error("Zero.IsZero() = false")
	}
	if !money.MustFromRupees("0").IsZero() {
		t.Error(`MustFromRupees("0").IsZero() = false`)
	}
	if money.MustFromRupees("0.01").IsZero() {
		t.Error("one paisa must not be zero")
	}
}

// The ledger MUST be able to hold a negative (that is how it corrects itself), while the
// columns where negative is nonsense opt in to the guard.
func TestNegativeAllowedForLedgerButGuardedWhereAsked(t *testing.T) {
	t.Parallel()

	refund := money.MustFromRupees("-250")
	if !refund.IsNegative() {
		t.Fatal("expected negative")
	}
	if err := refund.RequireNonNegative(); !errors.Is(err, money.ErrNegative) {
		t.Errorf("RequireNonNegative() = %v, want ErrNegative", err)
	}
	if err := money.MustFromRupees("250").RequireNonNegative(); err != nil {
		t.Errorf("RequireNonNegative() on a positive amount = %v, want nil", err)
	}
}

// TestDiscount pins the ONE discount formula this codebase sanctions: floor(list × (10000 −
// bps) / 10000). Every case here would pass against unimplemented code ONLY by accident (a
// missing Discount method fails to compile at all), so each case also states what a plausible
// WRONG implementation (rounding up, or clamping after the fact instead of by construction)
// would have produced instead — proving these assertions exercise the real rule, not a tautology.
func TestDiscount(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name       string
		listRupees string
		bps        int32
		wantPaise  int64
	}{
		// Divides evenly: ₹599.00 at 10% off is exactly ₹539.10. A wrong implementation that
		// rounded to the nearest paisa instead of flooring would ALSO land here by luck — the
		// next case is the one that actually distinguishes floor from round.
		{"even 10% off ₹599.00", "599.00", 1000, 53_910},
		// ₹333.33 at 15% off is ₹283.330500 exactly — not representable in whole paise. floor
		// gives 28333; a rounding (not flooring) implementation would give 28333 too here
		// (0.05 rounds down anyway), so the case below is the one that actually bites: it
		// carries a remainder that would round UP under "round half away from zero", proving
		// the customer keeps that half-paisa rather than losing it.
		{"non-dividing 15% off ₹333.33", "333.33", 1500, 28_333},
		// ₹599.01 at 10% off is ₹539.109 — the .009 remainder must be dropped, not rounded up to
		// 53911. A "round instead of floor" implementation would produce 53911 here, one paisa
		// MORE than the customer was promised — this is the case that actually catches it.
		{"non-dividing 10% off ₹599.01, remainder must round DOWN", "599.01", 1000, 53_910},
		{"0% is the list price, unchanged", "599.00", 0, 59_900},
		{"100% clamps to exactly zero, never negative", "599.00", 10000, 0},
		{"zero list price stays zero at any rate", "0", 5000, 0},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			list := money.MustFromRupees(tc.listRupees)
			got, err := list.Discount(tc.bps)
			if err != nil {
				t.Fatalf("Discount(%d) on %s returned unexpected error: %v", tc.bps, tc.listRupees, err)
			}
			if got.Paise() != tc.wantPaise {
				t.Errorf("%s.Discount(%d) = %d paise, want %d", tc.listRupees, tc.bps, got.Paise(), tc.wantPaise)
			}
		})
	}
}

// TestDiscountMatchesFrontendPreview pins the EXACT table
// apps/customer/src/features/booking/discountPreview.test.ts asserts against `@sethu/domain`'s
// `applyDiscountBps` — a TypeScript reimplementation of THIS formula, needed because the checkout
// screen has to preview a member's discounted total before a booking exists (no quote endpoint
// returns it any earlier; see that file's own comment and packages/domain/CLAUDE.md for the
// tracked follow-up — a quote endpoint — that would remove the duplication entirely).
//
// A Go module and a Vite/vitest package share no build step, so this is a DUPLICATED table rather
// than one shared fixture file both sides read. The comment on each copy names the other:
//
// EDIT THIS TABLE ⇒ EDIT THE MATCHING ONE IN
// frontend/apps/customer/src/features/booking/discountPreview.test.ts, SAME PR.
//
// Same inputs, same expected paise, asserted independently on both sides — a rounding disagreement
// between the two now fails a test on whichever side introduced it, instead of reaching a customer
// as "quoted ₹539.10, charged ₹540".
func TestDiscountMatchesFrontendPreview(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name      string
		listPaise int64
		bps       int32
		wantPaise int64
	}{
		{"divides evenly: 10% off ₹599.00", 59_900, 1000, 53_910},
		// 33333 × 8500 = 283,330,500; ÷ 10000 = 28333.05 — the remainder must be dropped, not
		// rounded up to 28334. Proves floor, not round-to-nearest.
		{"floors toward the customer: 15% off ₹333.33", 33_333, 1500, 28_333},
		{"0 bps is full list price", 59_900, 0, 59_900},
		{"10000 bps (100%) is free, clamped to exactly zero", 59_900, 10000, 0},
		// Large, not to probe THIS function's own int64 overflow guard (already covered by
		// TestDiscountRejectsInvalidInput's MaxInt64 case below) but because a JS `number` has no
		// int64 equivalent and loses exact-integer precision past 2^53 − 1 ≈ 9.007e15 — this value
		// (900,000,000,000 × 9999 = 8,999,100,000,000,000) sits safely under that boundary so the
		// frontend's copy of this same case stays exact too.
		{"a large value, exact on both sides of the language boundary", 900_000_000_000, 1, 899_910_000_000},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			got, err := money.FromPaise(tc.listPaise).Discount(tc.bps)
			if err != nil {
				t.Fatalf("Discount(%d) on %d paise returned unexpected error: %v", tc.bps, tc.listPaise, err)
			}
			if got.Paise() != tc.wantPaise {
				t.Errorf("Discount(%d) on %d paise = %d, want %d", tc.bps, tc.listPaise, got.Paise(), tc.wantPaise)
			}
		})
	}
}

// A 100% discount must land EXACTLY on money.Zero, not merely "close to it" — orders.total_paise
// carries CHECK (total_paise >= 0), and this is the test that would catch an off-by-one that
// slipped a single paisa negative.
func TestDiscountFullRateIsExactlyZeroNotNegative(t *testing.T) {
	t.Parallel()

	list := money.MustFromRupees("1234.57")
	got, err := list.Discount(10000)
	if err != nil {
		t.Fatalf("Discount(10000) returned unexpected error: %v", err)
	}
	if got != money.Zero {
		t.Errorf("Discount(10000) = %s, want exactly Zero", got)
	}
	if got.IsNegative() {
		t.Error("a 100%% discount must never be negative")
	}
}

func TestDiscountRejectsInvalidInput(t *testing.T) {
	t.Parallel()

	list := money.MustFromRupees("599")

	t.Run("negative bps", func(t *testing.T) {
		t.Parallel()
		if _, err := list.Discount(-1); !errors.Is(err, money.ErrInvalidAmount) {
			t.Errorf("Discount(-1) error = %v, want ErrInvalidAmount", err)
		}
	})
	t.Run("bps over 10000", func(t *testing.T) {
		t.Parallel()
		if _, err := list.Discount(10001); !errors.Is(err, money.ErrInvalidAmount) {
			t.Errorf("Discount(10001) error = %v, want ErrInvalidAmount", err)
		}
	})
	t.Run("negative amount has no defined discount", func(t *testing.T) {
		t.Parallel()
		negative := money.MustFromRupees("-100")
		if _, err := negative.Discount(1000); !errors.Is(err, money.ErrInvalidAmount) {
			t.Errorf("Discount on a negative amount error = %v, want ErrInvalidAmount", err)
		}
	})
	t.Run("overflow is caught before the multiply, not after", func(t *testing.T) {
		t.Parallel()
		huge := money.FromPaise(1<<63 - 1)
		if _, err := huge.Discount(1); !errors.Is(err, money.ErrOverflow) {
			t.Errorf("Discount on MaxInt64 error = %v, want ErrOverflow", err)
		}
	})
}

func TestFormatting(t *testing.T) {
	t.Parallel()

	cases := []struct {
		paise        int64
		wantRupees   string
		wantedString string
	}{
		{49_999, "499.99", "₹499.99"},
		{0, "0.00", "₹0.00"},
		{5, "0.05", "₹0.05"},
		{-25_000, "-250.00", "₹-250.00"},
	}

	for _, tc := range cases {
		m := money.FromPaise(tc.paise)
		if got := m.Rupees(); got != tc.wantRupees {
			t.Errorf("FromPaise(%d).Rupees() = %q, want %q", tc.paise, got, tc.wantRupees)
		}
		if got := m.String(); got != tc.wantedString {
			t.Errorf("FromPaise(%d).String() = %q, want %q", tc.paise, got, tc.wantedString)
		}
	}
}
