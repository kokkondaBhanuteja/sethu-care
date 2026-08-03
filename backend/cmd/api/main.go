// Command api is the SETHU-CARE backend: one deployable, one database.
//
// GO LESSON — compare this to Spring. There is no @SpringBootApplication scanning the
// classpath, no autoconfiguration, no dependency-injection container. Everything that
// happens at startup is written below, in order, and you can read all of it. That is
// the trade Go makes: more lines here, but zero magic to debug at 3am.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
	"golang.org/x/oauth2/google"

	"github.com/kokkondaBhanuteja/sethu-care/internal/address"
	"github.com/kokkondaBhanuteja/sethu-care/internal/adminaccount"
	"github.com/kokkondaBhanuteja/sethu-care/internal/alert"
	"github.com/kokkondaBhanuteja/sethu-care/internal/app"
	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/auth"
	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/config"
	"github.com/kokkondaBhanuteja/sethu-care/internal/customerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/dispatch"
	"github.com/kokkondaBhanuteja/sethu-care/internal/flow"
	"github.com/kokkondaBhanuteja/sethu-care/internal/gateway"
	"github.com/kokkondaBhanuteja/sethu-care/internal/httpapi"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/joblink"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/media"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/notifications"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/order"
	"github.com/kokkondaBhanuteja/sethu-care/internal/outbox"
	"github.com/kokkondaBhanuteja/sethu-care/internal/providerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
	"github.com/kokkondaBhanuteja/sethu-care/internal/razorpay"
	"github.com/kokkondaBhanuteja/sethu-care/internal/rescue"
	"github.com/kokkondaBhanuteja/sethu-care/internal/reviews"
	"github.com/kokkondaBhanuteja/sethu-care/internal/serviceability"
	"github.com/kokkondaBhanuteja/sethu-care/internal/shared/response"
	"github.com/kokkondaBhanuteja/sethu-care/internal/sms"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/subscription"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

func main() {
	// GO LESSON — main() does almost nothing but call run() and handle its error.
	// This is a well-known Go pattern: main can only os.Exit, which skips deferred
	// cleanup. Keeping the real work in a function that RETURNS AN ERROR means every
	// `defer` (closing the DB pool, draining the server) actually gets to run.
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	// Load .env for local development. This is 12-factor-safe: godotenv.Load NEVER overrides a
	// variable already set in the process environment, so in production (where the platform injects
	// real secrets) it is a harmless no-op, and a missing file is fine. Secrets live in .env
	// (gitignored); .env.example documents every key.
	if err := godotenv.Load(); err == nil {
		logger.Info("loaded .env")
	}

	settings, err := config.Load()
	if err != nil {
		return fmt.Errorf("loading config: %w", err)
	}
	if settings.UsingDevJWTSecret {
		logger.Warn("JWT_SECRET is not set — using an INSECURE built-in dev secret. Do not run this in production.")
	}

	// GO LESSON — context.Context is Go's answer to "how do I cancel things?". It is
	// threaded explicitly through every call that might block. Here it is wired to
	// SIGINT/SIGTERM, so Ctrl-C cancels every in-flight query rather than killing the
	// process mid-transaction.
	rootContext, stopSignals := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stopSignals()

	// storage.NewPool (not raw pgxpool.New) because it registers the google/uuid codec and
	// pings — the same pool the outbox worker and every repository rely on.
	pool, err := storage.NewPool(rootContext, settings.DatabaseURL)
	if err != nil {
		return fmt.Errorf("connecting to postgres: %w", err)
	}
	defer pool.Close()
	logger.Info("connected to postgres")

	// The domain services, and the outbox consumers that react to their events: auto-search
	// (ops), OTP issuance (verification), billing (ledger), and customer notifications. The
	// worker drives them all off the one event stream.
	// The Redis flow layer (locks, slot holds, rate limiting). A connect failure is NOT fatal — the
	// database is the real guard, so we log and run degraded (every primitive answers permissively).
	flowControl, err := flow.New(rootContext, settings.RedisURL)
	if err != nil {
		logger.Warn("Redis unavailable — running without the flow layer (DB remains the guard)", "err", err)
		flowControl = flow.Disabled()
	}
	defer func() {
		if err := flowControl.Close(); err != nil {
			logger.Error("closing flow controller", "err", err)
		}
	}()
	logger.Info("flow layer", "redis", flowControl.Enabled())

	// subscriptionService is created before bookingService because bookingService's own
	// construction wires it in — the quiet subscription's discount is asked for exactly once,
	// inside booking.Create, through the DiscountResolver seam (booking owns the function type;
	// subscription merely happens to satisfy it — see internal/booking/CLAUDE.md).
	subscriptionService := subscription.NewService(pool)
	bookingService := booking.NewService(pool, booking.WithFlow(flowControl), booking.WithCancelWindow(settings.CancelWindow),
		booking.WithOperatingHours(int(settings.OperatingOpenMinute), int(settings.OperatingCloseMinute)),
		booking.WithDiscountResolver(subscriptionService.ResolveDiscountBps))
	var identityOptions []identity.Option
	if settings.DemoPhone != "" && settings.DemoOTP != "" {
		identityOptions = append(identityOptions, identity.WithDemoAccount(settings.DemoPhone, settings.DemoOTP))
	}
	identityService := identity.NewService(pool, identityOptions...)
	// The admin console's account aggregate rides the identity OTP engine for its second
	// factor — the same challenges table, the same demo-account bypass.
	adminAccountService := adminaccount.NewService(pool, identityService)
	opsService := ops.New(pool, bookingService)
	auditService := audit.NewService(pool)
	alertService := alert.NewService(pool)
	providerService := providerops.NewService(pool, identityService, opsService, bookingService)
	customerService := customerops.NewService(pool)
	verificationService := verification.NewService(pool)
	ledgerService := ledger.NewService(pool)
	reviewService := reviews.NewService(pool)
	rescueService := rescue.New(pool, bookingService, ledgerService, auditService)

	// Push is now the ONLY routine channel by which a technician learns a job was assigned. Without
	// SETHU_FCM_PROJECT_ID, NoopSender drops sends rather than erroring, so the outbox never wedges
	// — but assignment then notifies nobody, so this must be loud, not a silent default.
	var pushSender push.Sender = push.NoopSender{}
	if settings.FCMProjectID != "" {
		pushSender = push.NewFCMSender(settings.FCMProjectID, googleAccessToken)
		logger.Info("FCM push enabled", "project", settings.FCMProjectID)
	} else {
		logger.Warn("push disabled: SETHU_FCM_PROJECT_ID is unset - technicians will NOT be notified of assignments")
	}
	pushService := push.NewService(pool, pushSender, logger)

	// OTP delivery: real SMS via MSG91 when configured, otherwise the code is only logged (dev).
	// The same sender carries both login codes and job start/completion codes.
	var otpSender sms.Sender = sms.NewLogSender(logger)
	if settings.MSG91AuthKey != "" && settings.MSG91TemplateID != "" {
		otpSender = sms.NewMSG91(settings.MSG91AuthKey, settings.MSG91TemplateID)
		logger.Info("MSG91 SMS enabled for OTP delivery")
	}

	// Push is a CONVENIENCE for a customer, never the only channel — SMS remains the floor for
	// anyone without the app installed or who declined notification permission. WithPushSender
	// makes Notify prefer push (for the small set of events worth a lock-screen banner) whenever
	// the customer has a registered device that accepts it, and fall back to SMS otherwise —
	// including when every registered device fails, so a stale token never leaves the customer
	// silent. See notifications.WithPushSender and app.NewCustomerPushSender for the full rule.
	//
	// ONLY wired when FCM is actually configured. NoopSender.Send returns nil (success) on every
	// call — that is correct for the technician's NotifyUser (an unconfigured transport must not
	// wedge the outbox), but it would be WRONG here: NotifyUserIfRegistered would read a dropped
	// send as "delivered", Notify would skip SMS, and a customer with a registered device would get
	// neither channel. Omitting WithPushSender when unconfigured keeps Notify on its pre-feature,
	// always-SMS path instead.
	notificationOptions := []notifications.Option{notifications.WithOTPSender(otpSender)}
	if settings.FCMProjectID != "" {
		notificationOptions = append(notificationOptions, notifications.WithPushSender(app.NewCustomerPushSender(pushService)))
	}
	notificationService := notifications.NewService(pool, notifications.NewLogSender(logger), logger, notificationOptions...)

	// catalogService/orderService/addressService are constructed here — earlier than the rest of
	// the router-only services below — because the appliance store's fulfilment consumers (slice
	// C3, wired into ConsumerDeps just below) need them: claiming units (catalog), reading the
	// paid order's lines (order), and finding the customer's delivery address (address).
	catalogService := catalog.New(pool)
	addressService := address.New(pool)
	// orderService owns slice C2's seam (see internal/order's CLAUDE.md): checkout writes a
	// PRODUCT order and its items, priced from catalogService at the moment of checkout —
	// booking.Create keeps writing SERVICE orders exactly as before, unaffected. It also takes
	// addressService now (slice C3 review: checkout captures and owns the delivery address,
	// verified to belong to the customer checking out — see order.Service.Checkout's own doc).
	orderService := order.NewService(pool, catalogService, addressService)

	// The outbox consumers (auto-search, dual-OTP, billing, credits, notifications, ratings) are
	// wired in one place — internal/app — so this composition root stays thin as they multiply.
	dispatcher := outbox.NewDispatcher()
	// jobLinkService is NOT wired into ConsumerDeps any more — nothing mints a new job link (see
	// ConsumerDeps's own comment on internal/app/consumers.go). It is still built and passed to
	// httpapi.WithJobLinks below: links already sent before this change must keep resolving through
	// the /jobs/link and /j/:token routes.
	jobLinkService := joblink.NewService(pool, settings.JobLinkTTL)

	app.RegisterConsumers(dispatcher, app.ConsumerDeps{
		Notifications: notificationService,
		Ops:           opsService,
		Verification:  verificationService,
		Ledger:        ledgerService,
		Identity:      identityService,
		Alert:         alertService,
		FailedCredit:  money.FromPaise(settings.FailedBookingCreditPaise),
		DevEchoOTP:    settings.DevEchoOTP,
		Logger:        logger,

		Push: pushService,

		// Slice C3 — fulfilment (see internal/app/consumers.go's order.paid/appliance.sold
		// handlers): claiming units, resolving the delivery address, and auto-creating the
		// delivery-and-install booking.
		Catalog: catalogService,
		Order:   orderService,
		Address: addressService,
		Booking: bookingService,
	})
	worker := outbox.NewWorker(pool, dispatcher, outbox.WithLogger(logger))

	var workerDone sync.WaitGroup
	workerDone.Add(1)
	go func() {
		defer workerDone.Done()
		// Run only ever returns because rootContext was cancelled (a normal shutdown). Any
		// other return would be a surprise worth logging.
		if err := worker.Run(rootContext); err != nil && !errors.Is(err, context.Canceled) {
			logger.Error("outbox worker exited unexpectedly", "err", err)
		}
	}()

	// The parked-event reconciler: a gateway webhook that beat its payment row is left RECEIVED;
	// this sweep retries it every couple of minutes so a lost race self-heals with no operator action.
	gatewayStore := gateway.NewStore(pool)
	workerDone.Add(1)
	go func() {
		defer workerDone.Done()
		ticker := time.NewTicker(2 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-rootContext.Done():
				return
			case <-ticker.C:
				if applied, err := gatewayStore.ReplayParked(rootContext, 5, 100, ledgerService.CaptureUPIPayment, logger); err != nil {
					logger.Error("parked-event replay failed", "err", err)
				} else if applied > 0 {
					logger.Info("replayed parked gateway events", "count", applied)
				}
			}
		}
	}()

	// Automated dispatch: the loop that turns SEARCHING into ASSIGNED without an operator.
	// Nothing else does — entering SEARCHING publishes no event, so there is no consumer to hook,
	// and a booking left alone sits on the customer's spinner forever.
	dispatchWorker := dispatch.New(pool, bookingService, dispatch.Options{
		Enabled:        settings.DispatchEnabled,
		Interval:       settings.DispatchInterval,
		Timeout:        settings.DispatchTimeout,
		BatchSize:      int32(settings.DispatchBatchSize),
		CandidateLimit: int32(settings.DispatchCandidateLimit),
	}, logger)
	workerDone.Add(1)
	go func() {
		defer workerDone.Done()
		if err := dispatchWorker.Run(rootContext); err != nil && !errors.Is(err, context.Canceled) {
			logger.Error("dispatch worker stopped", "err", err)
		}
	}()

	signer, err := auth.NewSigner(settings.JWTSecret, settings.JWTTTL)
	if err != nil {
		return fmt.Errorf("configuring jwt: %w", err)
	}

	serviceAreaService := serviceability.NewService(pool)
	razorpayClient := razorpay.New(settings.RazorpayKeyID, settings.RazorpayKeySecret, settings.RazorpayWebhookSecret)
	if razorpayClient.Configured() {
		logger.Info("Razorpay enabled for payment collection")
	}

	router := buildRouter(routerDependencies{
		pool:                pool,
		adminAccountService: adminAccountService,
		environment:         settings.Environment,
		bookingService:      bookingService,
		verificationService: verificationService,
		reviewService:       reviewService,
		subscriptionService: subscriptionService,
		ledgerService:       ledgerService,
		identityService:     identityService,
		catalogService:      catalogService,
		orderService:        orderService,
		serviceAreaService:  serviceAreaService,
		addressService:      addressService,
		opsService:          opsService,
		auditService:        auditService,
		alertService:        alertService,
		rescueService:       rescueService,
		providerService:     providerService,
		customerService:     customerService,
		pushService:         pushService,
		signer:              signer,
		jobLinkService:      jobLinkService,
		otpSender:           otpSender,
		devEchoOTP:          settings.DevEchoOTP,
		upiVPA:              settings.UPIVirtualAddress,
		upiPayee:            settings.UPIPayeeName,
		cloudinary:          media.NewCloudinary(settings.CloudinaryCloudName, settings.CloudinaryAPIKey, settings.CloudinaryAPISecret),
		razorpay:            razorpayClient,
		flow:                flowControl,
		logger:              logger,
	})
	// Per-IP burst protection. A generous ceiling that only sheds true floods; fails open on a
	// Redis blip. Health and the signature-authenticated webhook are exempt (never throttle those).
	router = httpapi.RateLimit(flowControl, 240, time.Minute, router)

	server := &http.Server{
		Addr:              settings.ListenAddr,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	// GO LESSON — goroutines and channels. `go func()` starts a concurrent lightweight
	// thread. We run the server in one so that main can sit and wait for EITHER the
	// server to die OR a shutdown signal, whichever comes first. serverErrors carries the
	// server's error back across that boundary; a channel is how goroutines talk.
	serverErrors := make(chan error, 1)
	go func() {
		logger.Info("listening", "addr", server.Addr)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			serverErrors <- err
		}
	}()

	// `select` blocks until one of its cases can proceed.
	select {
	case err := <-serverErrors:
		return fmt.Errorf("http server: %w", err)
	case <-rootContext.Done():
		logger.Info("shutdown signal received, draining")
	}

	// Graceful shutdown on a FRESH context — rootContext is already cancelled, so reusing it
	// would abort in-flight requests instantly, which is the opposite of draining.
	shutdownContext, cancelShutdown := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancelShutdown()

	logger.Info("draining http server")
	if err := server.Shutdown(shutdownContext); err != nil {
		return fmt.Errorf("draining http server: %w", err)
	}

	// rootContext is already cancelled, so the worker is on its way out; wait for its current
	// batch to finish before we close the pool under it.
	workerDone.Wait()
	//GO LESSON — Wait() blocks until the WaitGroup counter is zero. It's a simple way to
	logger.Info("stopped cleanly")
	return nil
}

// routerDependencies collects everything the router needs, so buildRouter takes one
// parameter instead of many positional ones.
type routerDependencies struct {
	pool                *pgxpool.Pool
	adminAccountService *adminaccount.Service
	environment         string
	bookingService      *booking.Service
	verificationService *verification.Service
	reviewService       *reviews.Service
	subscriptionService *subscription.Service
	ledgerService       *ledger.Service
	identityService     *identity.Service
	catalogService      *catalog.Catalog
	orderService        *order.Service
	serviceAreaService  *serviceability.Service
	addressService      *address.Service
	opsService          *ops.Service
	auditService        *audit.Service
	alertService        *alert.Service
	rescueService       *rescue.Service
	providerService     *providerops.Service
	customerService     *customerops.Service
	pushService         *push.Service
	signer              *auth.Signer
	jobLinkService      *joblink.Service
	otpSender           sms.Sender
	devEchoOTP          bool
	upiVPA              string
	upiPayee            string
	cloudinary          *media.Cloudinary
	razorpay            *razorpay.Client
	flow                *flow.Controller
	logger              *slog.Logger
}

func buildRouter(dependencies routerDependencies) http.Handler {
	// Go 1.22+ ServeMux understands method and path patterns natively — no router
	// library needed yet. We add one only when we actually need middleware chains.
	mux := http.NewServeMux()

	// The huma API wraps the mux: every operation is registered through it, producing the OpenAPI
	// contract the mobile client is generated from, and sharing one router. RegisterAll is the
	// single operation list, shared with the tests and the OpenAPI generator.
	humaAPI := httpapi.NewHumaAPI(mux, dependencies.signer, httpapi.WithJobLinks(dependencies.jobLinkService))
	httpapi.RegisterAll(humaAPI, httpapi.Dependencies{
		Identity:      dependencies.identityService,
		Catalog:       dependencies.catalogService,
		Order:         dependencies.orderService,
		ServiceAreas:  dependencies.serviceAreaService,
		Address:       dependencies.addressService,
		Ops:           dependencies.opsService,
		Ledger:        dependencies.ledgerService,
		Verification:  dependencies.verificationService,
		Booking:       dependencies.bookingService,
		Audit:         dependencies.auditService,
		Alert:         dependencies.alertService,
		Rescue:        dependencies.rescueService,
		Providers:     dependencies.providerService,
		Customers:     dependencies.customerService,
		Reviews:       dependencies.reviewService,
		Subscription:  dependencies.subscriptionService,
		Push:          dependencies.pushService,
		Cloudinary:    dependencies.cloudinary,
		Signer:        dependencies.signer,
		OTPSender:     dependencies.otpSender,
		Razorpay:      dependencies.razorpay,
		UPIVPA:        dependencies.upiVPA,
		UPIPayee:      dependencies.upiPayee,
		DevEchoOTP:    dependencies.devEchoOTP,
		Flow:          dependencies.flow,
		Logger:        dependencies.logger,
		AdminAccounts: dependencies.adminAccountService,
		Environment:   dependencies.environment,
	})

	// Razorpay's payment webhook — a RAW route (not huma): it needs the exact bytes for its HMAC
	// signature and carries no bearer token. Kept out of the OpenAPI contract on purpose.
	mux.Handle("POST /webhooks/razorpay", httpapi.NewRazorpayWebhookHandler(
		dependencies.razorpay, dependencies.ledgerService,
		gateway.NewStore(dependencies.pool), dependencies.logger))

	mux.HandleFunc("GET /health", func(writer http.ResponseWriter, request *http.Request) {
		pingContext, cancelPing := context.WithTimeout(request.Context(), 2*time.Second)
		defer cancelPing()

		status := map[string]string{"status": "UP", "db": "UP"}
		statusCode := http.StatusOK

		if err := dependencies.pool.Ping(pingContext); err != nil {
			// A health check that reports UP while the database is unreachable is worse
			// than no health check — it tells the load balancer to keep sending traffic.
			dependencies.logger.Error("health: database unreachable", "err", err)
			status["status"], status["db"] = "DOWN", "DOWN"
			statusCode = http.StatusServiceUnavailable
		}

		response.JSON(writer, statusCode, status)
	})

	// CORS so the web surfaces (admin dashboard, local web previews) can call the API from a
	// different origin. The API is Bearer-token (no cookies), so a wildcard origin is safe; a
	// production deployment should restrict it to known origins via config.
	return withCORS(mux)
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Access-Control-Allow-Origin", "*")
		writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		// Idempotency-Key rides every admin mutation (contract §Idempotency) — without it here,
		// the browser preflight rejects all six rescue writes.
		writer.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key")
		if request.Method == http.MethodOptions {
			writer.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(writer, request)
	})
}

// firebaseMessagingScope is the OAuth2 scope FCM's HTTP v1 send endpoint requires.
const firebaseMessagingScope = "https://www.googleapis.com/auth/firebase.messaging"

// googleAccessToken mints a live OAuth2 bearer for the FCM HTTP v1 API from Application Default
// Credentials — a service account key file named by GOOGLE_APPLICATION_CREDENTIALS, or the ambient
// metadata server in a GCP deployment. It is injected into push.NewFCMSender as a function rather
// than resolved inside internal/push, so that package stays testable with zero credentials
// configured, and this file is the only place that ever touches a Google credential.
func googleAccessToken(ctx context.Context) (string, error) {
	credentials, err := google.FindDefaultCredentials(ctx, firebaseMessagingScope)
	if err != nil {
		return "", fmt.Errorf("loading google application credentials: %w", err)
	}
	token, err := credentials.TokenSource.Token()
	if err != nil {
		return "", fmt.Errorf("minting google oauth2 token: %w", err)
	}
	return token.AccessToken, nil
}
