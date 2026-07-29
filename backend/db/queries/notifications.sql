-- name: InsertNotification :execrows
-- ON CONFLICT DO NOTHING against the (booking_id, event_type) unique index makes this
-- idempotent: a redelivered event inserts nothing and returns 0 rows affected. No duplicate
-- SMS on a redelivery.
INSERT INTO notification_log (recipient_id, channel, event_type, booking_id, body)
VALUES (@recipient_id, @channel, @event_type, @booking_id, @body)
ON CONFLICT (booking_id, event_type) WHERE booking_id IS NOT NULL DO NOTHING;

-- name: GetNotificationRecipient :one
-- For a booking event, the recipient is the customer.
SELECT u.id, u.name, u.phone
  FROM bookings b
  JOIN users u ON u.id = b.customer_id
 WHERE b.id = $1;

-- name: GetUserContact :one
-- Name and phone for one user, by id.
--
-- GetNotificationRecipient resolves a booking to its CUSTOMER, which is right for every
-- customer-facing message but cannot address the technician. The job-link SMS already knows who
-- it is for — IssueIfAbsent returns the technician id — so this reads that user directly rather
-- than re-deriving booking → technician, which would be a second source of truth that can
-- disagree if the job is reassigned mid-flight.
SELECT id, name, phone FROM users WHERE id = @user_id;
