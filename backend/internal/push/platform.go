package push

import (
	"errors"
	"fmt"
)

// Platform is the OS (or web) a device token belongs to. Stored as TEXT + CHECK on
// device_tokens.platform; the schema drift test (internal/schema) pins this list against that
// CHECK constraint.
type Platform string

const (
	PlatformIOS     Platform = "ios"
	PlatformAndroid Platform = "android"
	PlatformWeb     Platform = "web"
)

// AllPlatforms lists every platform, in declaration order. The drift test asserts this set equals
// device_tokens.platform's CHECK constraint.
func AllPlatforms() []Platform {
	return []Platform{PlatformIOS, PlatformAndroid, PlatformWeb}
}

func (platform Platform) Valid() bool {
	switch platform {
	case PlatformIOS, PlatformAndroid, PlatformWeb:
		return true
	default:
		return false
	}
}

func (platform Platform) String() string { return string(platform) }

// ErrInvalidPlatform means the caller sent a platform outside the known set. The HTTP handler
// already enforces this via its enum tag before the request reaches Register, but Register
// validates independently so any other caller of the service gets the same guarantee — and so a
// bad value is rejected here rather than surfacing as a raw CHECK-constraint violation from
// Postgres.
var ErrInvalidPlatform = errors.New("push: invalid platform")

// ParsePlatform validates a raw string at a trust boundary.
func ParsePlatform(raw string) (Platform, error) {
	platform := Platform(raw)
	if !platform.Valid() {
		return "", fmt.Errorf("%w: %q", ErrInvalidPlatform, raw)
	}
	return platform, nil
}
