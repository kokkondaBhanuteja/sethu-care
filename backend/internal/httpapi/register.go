package httpapi

import (
	"log/slog"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/address"
	"github.com/kokkondaBhanuteja/sethu-care/internal/adminaccount"
	"github.com/kokkondaBhanuteja/sethu-care/internal/alert"
	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/auth"
	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/customerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/flow"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/media"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/order"
	"github.com/kokkondaBhanuteja/sethu-care/internal/providerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
	"github.com/kokkondaBhanuteja/sethu-care/internal/razorpay"
	"github.com/kokkondaBhanuteja/sethu-care/internal/rescue"
	"github.com/kokkondaBhanuteja/sethu-care/internal/reviews"
	"github.com/kokkondaBhanuteja/sethu-care/internal/serviceability"
	"github.com/kokkondaBhanuteja/sethu-care/internal/sms"
	"github.com/kokkondaBhanuteja/sethu-care/internal/subscription"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

// Dependencies is everything the HTTP layer needs to serve its operations. Collecting it in one
// struct lets RegisterAll be the single list of operations — so the production server, the tests,
// and the OpenAPI generator all register exactly the same surface and cannot drift.
type Dependencies struct {
	Identity     *identity.Service
	Catalog      *catalog.Catalog
	Order        *order.Service
	ServiceAreas *serviceability.Service
	Address      *address.Service
	Ops          *ops.Service
	Ledger       *ledger.Service
	Verification *verification.Service
	Booking      *booking.Service
	Audit        *audit.Service
	Alert        *alert.Service
	Rescue       *rescue.Service
	Providers    *providerops.Service
	Customers    *customerops.Service
	Reviews      *reviews.Service
	Subscription *subscription.Service
	Push         *push.Service
	Cloudinary   *media.Cloudinary
	Signer       *auth.Signer
	OTPSender    sms.Sender
	Razorpay     *razorpay.Client
	UPIVPA       string
	UPIPayee     string
	DevEchoOTP   bool
	Flow         *flow.Controller
	Logger       *slog.Logger

	// AdminAccounts serves the admin console's sign-in and settings families; Environment
	// names the deployment ("development", "staging", "production") for /admin/version.
	AdminAccounts *adminaccount.Service
	Environment   string
}

// RegisterAll registers every HTTP operation on the huma API. This is THE list of the API's
// surface; adding an endpoint means adding it here, once, and it appears in the served router,
// the tests, and the generated OpenAPI contract together.
//
// The OpenAPI generator (cmd/genopenapi) calls this with nil services: registration only reads
// each operation's input/output TYPES to build the schema and never invokes a handler, so the
// services are not needed to produce the spec.
func RegisterAll(api huma.API, deps Dependencies) {
	NewAuthHandler(deps.Identity, deps.Providers, deps.Signer, deps.OTPSender, deps.Logger, deps.DevEchoOTP).RegisterHuma(api)
	NewCatalogHandler(deps.Catalog, deps.Logger).RegisterHuma(api)
	NewProductHandler(deps.Catalog, deps.Cloudinary, deps.Logger).RegisterHuma(api)
	NewAdminProductHandler(deps.Catalog, deps.Cloudinary, deps.Logger).RegisterHuma(api)
	NewOrderHandler(deps.Order, deps.Ledger, deps.Razorpay, deps.Audit, deps.Flow, deps.UPIVPA, deps.UPIPayee, deps.Logger).RegisterHuma(api)
	NewServiceabilityHandler(deps.ServiceAreas, deps.Logger).RegisterHuma(api)
	NewAddressHandler(deps.Address, deps.Logger).RegisterHuma(api)
	NewOpsHandler(deps.Ops, deps.Logger).RegisterHuma(api)
	NewCashHandler(deps.Ledger, deps.Logger).RegisterHuma(api)
	NewPaymentHandler(deps.Ledger, deps.Razorpay, deps.UPIVPA, deps.UPIPayee, deps.Logger).RegisterHuma(api)
	NewPhotoHandler(deps.Verification, deps.Cloudinary, deps.Logger).RegisterHuma(api)
	NewLocationHandler(deps.Identity, deps.Verification, deps.Logger).RegisterHuma(api)
	NewProfileHandler(deps.Providers, deps.Logger).RegisterHuma(api)
	NewDeviceHandler(deps.Push, deps.Logger).RegisterHuma(api)
	New(deps.Booking, deps.Verification, deps.Reviews, deps.Audit, deps.Flow, deps.Logger).RegisterHuma(api)
	NewSubscriptionHandler(deps.Subscription, deps.Logger).RegisterHuma(api)
	NewAdminHandler(deps.Logger, deps.Ops, deps.Booking, deps.Ledger, deps.Audit,
		deps.Alert, deps.Rescue, deps.Providers, deps.Customers, deps.Subscription, deps.Flow,
		deps.AdminAccounts, deps.Signer, deps.OTPSender, deps.DevEchoOTP, deps.Environment).RegisterHuma(api)
}
