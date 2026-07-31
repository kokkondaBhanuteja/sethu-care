package push

import "context"

// NoopSender drops every notification. It is what runs until FCM credentials are configured, and
// what the test harnesses and the spec generator use.
//
// Dropping is correct rather than erroring: an unconfigured push transport must not fail the
// outbox consumer and wedge the dispatch pipeline behind infinite retries.
type NoopSender struct{}

func (NoopSender) Send(context.Context, string, Notification) error { return nil }
