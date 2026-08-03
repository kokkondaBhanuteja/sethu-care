-- name: InsertLedgerEntry :exec
-- One append-only row. The database CHECK enforces the attach rules (REVENUE -> order,
-- CASH_CUSTODY -> booking + technician + method=CASH), so a malformed entry is rejected here,
-- not discovered later. actor_user_id is who performed the action that wrote this row (nil for
-- system/webhook-driven kinds — REVENUE, CASH_CUSTODY, CREDIT_ISSUED — which nobody names).
INSERT INTO ledger_entries (kind, amount_paise, order_id, booking_id, customer_id, technician_id, method, memo, actor_user_id)
VALUES (@kind, @amount_paise, @order_id, @booking_id, @customer_id, @technician_id, @method, @memo, @actor_user_id);

-- name: GetBookingCashCustody :one
-- The cash a technician is holding for a booking (the CASH_CUSTODY row), so a deposit can
-- match its amount and be attributed to the right technician.
SELECT amount_paise, technician_id, created_at
  FROM ledger_entries
 WHERE booking_id = $1 AND kind = 'CASH_CUSTODY'
 LIMIT 1;

-- name: DepositExistsForBooking :one
SELECT EXISTS (
  SELECT 1 FROM ledger_entries WHERE booking_id = $1 AND kind = 'CASH_DEPOSIT'
) AS exists;

-- name: ListCashReconciliation :many
-- The admin reconciliation view: every technician who still owes a deposit, oldest first.
SELECT
  position.technician_id, u.name,
  position.collected_paise, position.deposited_paise, position.outstanding_paise,
  position.oldest_collection_at::timestamptz AS oldest_collection_at
FROM technician_cash_position position
JOIN users u ON u.id = position.technician_id
WHERE position.outstanding_paise > 0
ORDER BY position.oldest_collection_at;

-- name: GetTechnicianCashPosition :one
-- One technician's own cash standing, for the provider app's cash-held summary. Returns no row
-- when they have never collected cash — the caller reads that as an all-zero position.
SELECT
  position.collected_paise, position.deposited_paise, position.outstanding_paise
FROM technician_cash_position position
WHERE position.technician_id = @technician_id;

-- name: CreditExistsForOrder :one
-- Idempotency guard for the failed-booking credit consumer.
SELECT EXISTS (
  SELECT 1 FROM ledger_entries WHERE order_id = $1 AND kind = 'CREDIT_ISSUED'
) AS exists;

-- name: CompletionLedgerExists :one
-- Idempotency guard for the booking.completed consumer: has this booking already been billed?
-- REVENUE attaches to the order; CASH_CUSTODY to the booking. In P1 an order has one booking,
-- so either presence means "already recorded".
SELECT EXISTS (
  SELECT 1 FROM ledger_entries
   WHERE (order_id = @order_id AND kind = 'REVENUE')
      OR (booking_id = @booking_id AND kind = 'CASH_CUSTODY')
) AS exists;

-- name: ListTechnicianDeposits :many
-- The technician's own clearing log. Ordered newest-first and capped by the caller: this is
-- "what have I handed over recently", not an accounting export. received_by_name is empty in
-- TWO cases: a NULL actor_user_id (a deposit recorded before this column existed, or any row
-- nothing ever wrote an actor for — never substitute "system" or "admin" for it), AND a
-- self-deposit, where actor_user_id = technician_id — the technician handed cash to themselves,
-- so naming them as "received by" would imply a third-party confirmation that never happened.
-- The self-deposit case is suppressed HERE, by id comparison, rather than by the caller comparing
-- names: names collide, ids don't.
SELECT deposit.booking_id, deposit.amount_paise, deposit.created_at,
       (CASE WHEN deposit.actor_user_id = deposit.technician_id THEN ''
             ELSE COALESCE(receiver.name, '')
        END)::text AS received_by_name
FROM ledger_entries deposit
LEFT JOIN users receiver ON receiver.id = deposit.actor_user_id
WHERE deposit.kind = 'CASH_DEPOSIT'
  AND deposit.technician_id = @technician_id
ORDER BY deposit.created_at DESC
LIMIT @row_limit::int;

-- name: GetRevenueEntryForOrder :one
-- The REVENUE row for an order — the money-moved record behind the console's payment panel.
-- In P1 an order has exactly one booking, so one REVENUE row is the whole story.
SELECT amount_paise, method, created_at
FROM ledger_entries
WHERE order_id = $1 AND kind = 'REVENUE'
ORDER BY created_at
LIMIT 1;

-- ---------------------------------------------------------------------------
-- Admin refunds (internal/ledger, driven by the rescue console).

-- name: InsertAdminCredit :one
-- An admin-decided refund/goodwill credit. CREDIT_ISSUED attaches to the ORDER (the CHECK
-- requires it). The id is minted by the CALLER so the refund receipt — stored in the same
-- transaction as its idempotent-replay record — can name the credit before it exists.
INSERT INTO ledger_entries (id, kind, amount_paise, order_id, customer_id, memo)
VALUES (@id, 'CREDIT_ISSUED', @amount_paise, @order_id, @customer_id, @memo)
RETURNING created_at;

-- name: InsertCreditReversal :one
-- The offsetting row an undo writes: a CREDIT_REDEEMED pointing at the credit it takes
-- back. The ledger is append-only — this is how a refund is "reversed".
INSERT INTO ledger_entries (kind, amount_paise, order_id, customer_id, memo, reverses_entry_id)
VALUES ('CREDIT_REDEEMED', @amount_paise, @order_id, @customer_id, @memo, @reverses_entry_id)
RETURNING id;

-- name: AdminCreditTotalsForOrder :one
-- What has already been credited (and taken back) against an order — the refund screen's
-- alreadyRefunded figure, over the whole credit history.
SELECT
  COALESCE(SUM(amount_paise) FILTER (WHERE kind = 'CREDIT_ISSUED'), 0)::bigint   AS issued_paise,
  COALESCE(SUM(amount_paise) FILTER (WHERE kind = 'CREDIT_REDEEMED'), 0)::bigint AS redeemed_paise
FROM ledger_entries
WHERE order_id = $1;

-- name: AdminLatestUnreversedCreditForOrder :one
-- The credit an undo-cancel must offset: the newest CREDIT_ISSUED on the order that no
-- reversal row points at yet.
SELECT credit.id, credit.amount_paise, credit.customer_id
FROM ledger_entries credit
WHERE credit.order_id = $1
  AND credit.kind = 'CREDIT_ISSUED'
  AND NOT EXISTS (
    SELECT 1 FROM ledger_entries reversal WHERE reversal.reverses_entry_id = credit.id
  )
ORDER BY credit.created_at DESC, credit.id DESC
LIMIT 1;

-- name: InsertReturnCredit :one
-- Slice C4's return credit (00039_appliance_returns.sql). One CREDIT_ISSUED keyed to the RETURN,
-- not merely to the order — ledger_entries_one_credit_per_return_idx is what makes "one credit
-- per return" structural, at the grain the order-grained CreditExistsForOrder guard cannot reach.
--
-- THERE IS DELIBERATELY NO EXISTENCE CHECK IN FRONT OF THIS INSERT. Reusing CreditExistsForOrder
-- would silently skip the return credit on an order that already carries a goodwill or
-- out-of-stock credit (internal/ledger's IssueFailureCredit and RecordOutOfStockRefund both write
-- one against the order); the unique index above is both the idempotency guarantee and the
-- correctness one, and it cannot be fooled by a second credit of a different provenance.
--
-- Sign is POSITIVE, matching IssueFailureCredit and RecordAdminCredit: CREDIT_ISSUED already
-- means "we owe the customer", so the amount is the size of the debt, not a signed adjustment.
INSERT INTO ledger_entries (kind, amount_paise, order_id, customer_id, return_id, memo)
VALUES ('CREDIT_ISSUED', @amount_paise, @order_id, @customer_id, @return_id, @memo)
RETURNING id;
