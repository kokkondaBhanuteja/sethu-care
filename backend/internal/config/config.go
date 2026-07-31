// Package config loads and validates every environment-driven setting once, at startup, so
// the rest of the program receives a typed, checked Config instead of reaching into
// os.Getenv from scattered places. A bad setting fails the boot here, loudly, rather than
// surfacing as a confusing error deep in a request later.
package config

import (
	"fmt"
	"os"
	"strconv"
	"time"
)

// defaultDevJWTSecret is used only when JWT_SECRET is unset, to let a developer run with zero
// setup. UsingDevJWTSecret is set so the caller can warn; it is deliberately long enough to
// satisfy the signer's minimum length.
const defaultDevJWTSecret = "sethu-care-insecure-dev-secret-change-me"

// Config is the fully resolved configuration for one run of the API.
type Config struct {
	DatabaseURL string

	// Environment names the deployment ("development", "staging", "production"). Read from
	// APP_ENV; surfaces in /admin/version and is the future hook for prod fail-fast checks.
	Environment string
	// RedisURL backs the flow layer (locks, slot holds, rate limiting). Empty disables it — the
	// service still runs correctly (the database is the real guard), just without smoothing.
	RedisURL   string
	ListenAddr string

	JWTSecret         string
	JWTTTL            time.Duration
	UsingDevJWTSecret bool

	// DevEchoOTP returns OTP codes in the HTTP response (dev only — there is no SMS provider
	// yet). Off unless SETHU_DEV_OTP=true, so it cannot leak by default.
	DevEchoOTP bool

	// FailedBookingCreditPaise is the goodwill credit issued when a booking FAILS (nobody
	// could be found). Default ₹100.
	FailedBookingCreditPaise int64

	// UPIVirtualAddress and UPIPayeeName build the customer-facing UPI QR/intent for a
	// collection (upi://pay?pa=<vpa>&pn=<name>...). The money lands in the company account.
	UPIVirtualAddress string
	UPIPayeeName      string

	// Cloudinary credentials for signed direct uploads of work photos. The backend signs the
	// upload and verifies the result; the file bytes never pass through us.
	CloudinaryCloudName string
	CloudinaryAPIKey    string
	CloudinaryAPISecret string

	// DemoPhone / DemoOTP enable a fixed bypass code for one reserved number, so App Store review
	// can log in without a real SMS. Both empty = disabled. Never point at a real user's phone.
	DemoPhone string
	DemoOTP   string

	// MSG91 credentials for delivering OTP SMS via a DLT-approved template. When AuthKey and
	// TemplateID are set, real SMS is sent; otherwise codes are only logged (dev).
	MSG91AuthKey    string
	MSG91SenderID   string
	MSG91TemplateID string

	// Razorpay credentials for hosted payment links + webhook capture. When KeyID/KeySecret are
	// set, a real payment link is created; otherwise the customer gets a upi:// intent and an admin
	// captures by hand. WebhookSecret authenticates the capture callback.
	RazorpayKeyID         string
	RazorpayKeySecret     string
	RazorpayWebhookSecret string

	// OperatingOpenMinute / OperatingCloseMinute bound when a customer may place a booking, in
	// minutes past midnight IST (7am–9pm is 420/1260). Equal values mean ALWAYS OPEN, which is
	// the default: an unconfigured deployment must not refuse every booking.
	OperatingOpenMinute  int64
	OperatingCloseMinute int64

	// CancelWindow is how long after CONFIRM a customer may cancel unconditionally
	// (Booking-Workflow-Decisions D2, one minute). It is a FLOOR, not the whole rule: past it
	// the customer keeps CANCEL until a technician is actually committed to the job.
	CancelWindow time.Duration

	// The automated dispatch worker (internal/dispatch). Enabled defaults TRUE — with it off,
	// bookings reach SEARCHING and stop, which looks to a customer exactly like the product not
	// working. Set it false on every replica but one: see the concurrency note on dispatch.Run.
	DispatchEnabled        bool
	DispatchInterval       time.Duration
	DispatchTimeout        time.Duration
	DispatchBatchSize      int64
	DispatchCandidateLimit int64

	// The technician's per-job SMS link. BaseURL is the origin the job page is served from; TTL is
	// a hygiene backstop on the credential, NOT its validity rule — a link stops working when the
	// job is reassigned away, which is decided at resolve time, not by a clock. Now an ops
	// BREAK-GLASS, not the routine assignment path — see FCMProjectID below.
	JobLinkBaseURL string
	JobLinkTTL     time.Duration

	// FCMProjectID is the Firebase project push sends through. EMPTY DISABLES PUSH — the NoopSender
	// runs instead, so every environment without credentials still boots and dispatches.
	FCMProjectID string // SETHU_FCM_PROJECT_ID
}

// Load reads the environment, applies defaults, validates, and returns a Config. The only
// error it returns is for a value that is present but malformed (e.g. an unparseable
// duration); missing values fall back to defaults.
func Load() (Config, error) {
	jwtSecret := os.Getenv("JWT_SECRET")
	usingDevSecret := false
	if jwtSecret == "" {
		jwtSecret = defaultDevJWTSecret
		usingDevSecret = true
	}

	jwtTTL, err := durationEnv("JWT_TTL", 24*time.Hour)
	if err != nil {
		return Config{}, err
	}

	dispatchInterval, err := durationEnv("SETHU_DISPATCH_INTERVAL", 5*time.Second)
	if err != nil {
		return Config{}, err
	}

	dispatchTimeout, err := durationEnv("SETHU_DISPATCH_TIMEOUT", 10*time.Minute)
	if err != nil {
		return Config{}, err
	}

	// The literal is deliberate: config is a stdlib-only leaf and must not import booking to
	// borrow booking.DefaultCancelWindow. Keep the two in step.
	cancelWindow, err := durationEnv("SETHU_CANCEL_WINDOW", time.Minute)
	if err != nil {
		return Config{}, err
	}

	jobLinkTTL, err := durationEnv("SETHU_JOB_LINK_TTL", 7*24*time.Hour)
	if err != nil {
		return Config{}, err
	}

	configuration := Config{
		DatabaseURL:              stringEnv("DATABASE_URL", "postgres://sethu:sethu@127.0.0.1:5434/sethu?sslmode=disable"),
		Environment:              stringEnv("APP_ENV", "development"),
		RedisURL:                 os.Getenv("REDIS_URL"),
		ListenAddr:               stringEnv("ADDR", ":8080"),
		JWTSecret:                jwtSecret,
		JWTTTL:                   jwtTTL,
		UsingDevJWTSecret:        usingDevSecret,
		DevEchoOTP:               os.Getenv("SETHU_DEV_OTP") == "true",
		FailedBookingCreditPaise: intEnv("SETHU_FAILED_CREDIT_PAISE", 10000),
		UPIVirtualAddress:        stringEnv("SETHU_UPI_VPA", "sethucare@upi"),
		UPIPayeeName:             stringEnv("SETHU_UPI_PAYEE", "SETHU-CARE"),
		CloudinaryCloudName:      os.Getenv("CLOUDINARY_CLOUD_NAME"),
		CloudinaryAPIKey:         os.Getenv("CLOUDINARY_API_KEY"),
		CloudinaryAPISecret:      os.Getenv("CLOUDINARY_API_SECRET"),
		DemoPhone:                os.Getenv("SETHU_DEMO_PHONE"),
		DemoOTP:                  os.Getenv("SETHU_DEMO_OTP"),
		MSG91AuthKey:             os.Getenv("MSG91_AUTH_KEY"),
		MSG91SenderID:            os.Getenv("MSG91_SENDER_ID"),
		MSG91TemplateID:          os.Getenv("MSG91_OTP_TEMPLATE_ID"),
		RazorpayKeyID:            os.Getenv("RAZORPAY_KEY_ID"),
		RazorpayKeySecret:        os.Getenv("RAZORPAY_KEY_SECRET"),
		RazorpayWebhookSecret:    os.Getenv("RAZORPAY_WEBHOOK_SECRET"),

		CancelWindow:         cancelWindow,
		OperatingOpenMinute:  intEnv("SETHU_HOURS_OPEN_MINUTE", 0),
		OperatingCloseMinute: intEnv("SETHU_HOURS_CLOSE_MINUTE", 0),

		DispatchEnabled:        boolEnv("SETHU_DISPATCH_ENABLED", true),
		DispatchInterval:       dispatchInterval,
		DispatchTimeout:        dispatchTimeout,
		DispatchBatchSize:      intEnv("SETHU_DISPATCH_BATCH", 50),
		DispatchCandidateLimit: intEnv("SETHU_DISPATCH_CANDIDATES", 5),

		JobLinkBaseURL: stringEnv("SETHU_JOB_LINK_BASE_URL", "https://sethucare.in"),
		JobLinkTTL:     jobLinkTTL,

		FCMProjectID: os.Getenv("SETHU_FCM_PROJECT_ID"),
	}
	return configuration, nil
}

// boolEnv reads a flag that defaults to TRUE. The `os.Getenv(x) == "true"` idiom used elsewhere
// cannot express that — an unset variable would silently mean off, which for the dispatch worker
// means bookings quietly never get assigned.
func boolEnv(key string, fallback bool) bool {
	switch os.Getenv(key) {
	case "":
		return fallback
	case "true", "1", "yes":
		return true
	default:
		return false
	}
}

func intEnv(key string, fallback int64) int64 {
	if raw := os.Getenv(key); raw != "" {
		if parsed, err := strconv.ParseInt(raw, 10, 64); err == nil {
			return parsed
		}
	}
	return fallback
}

func stringEnv(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func durationEnv(key string, fallback time.Duration) (time.Duration, error) {
	raw := os.Getenv(key)
	if raw == "" {
		return fallback, nil
	}
	// Accept either a Go duration ("24h") or a plain number of seconds.
	if parsed, err := time.ParseDuration(raw); err == nil {
		return parsed, nil
	}
	if seconds, err := strconv.Atoi(raw); err == nil {
		return time.Duration(seconds) * time.Second, nil
	}
	return 0, fmt.Errorf("config: %s=%q is not a valid duration (want e.g. \"24h\" or a number of seconds)", key, raw)
}
