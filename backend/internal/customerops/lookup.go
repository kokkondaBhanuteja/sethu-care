package customerops

// The lookup read model (admin spec §6.23). Search-first: an operator is on the phone to someone
// and needs the record in seconds. Rows carry a MASKED phone only — the full number is a profile
// concern, and masking at the source means no caller can leak it by forgetting.

import (
	"context"
	"encoding/base64"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// DefaultPageSize is the page the console asks for when it names none.
const DefaultPageSize int32 = 20

// MaxPageSize caps what a caller can ask for, so a crafted limit cannot pull the whole book.
const MaxPageSize int32 = 100

// ListInput is one page of the lookup.
type ListInput struct {
	// Search matches name or phone, case-insensitively. Empty lists everyone by name.
	Search string
	Limit  int32
	Cursor string
}

// ListItem is one lookup row.
type ListItem struct {
	ID                 uuid.UUID
	Name               string
	MaskedPhone        string
	JoinedAt           time.Time
	LastBookingAt      *time.Time
	Status             Standing
	TotalBookings      int32
	LifetimeValuePaise int64
	Flags              []Flag
}

// ListResult is the page plus what the count line needs.
type ListResult struct {
	Items      []ListItem
	Total      int32
	NextCursor string
}

// List returns one page of customers under the search filter, ordered by name. Pagination is a
// keyset on (name, id) rather than an offset: an operator working a list while new customers sign
// up must not see a row twice or skip one, which is exactly what OFFSET does under concurrent
// inserts.
func (service *Service) List(ctx context.Context, in ListInput) (ListResult, error) {
	limit := in.Limit
	if limit <= 0 {
		limit = DefaultPageSize
	}
	if limit > MaxPageSize {
		limit = MaxPageSize
	}

	queries := sqlcgen.New(service.pool)

	params := sqlcgen.AdminListCustomersParams{
		Search: strings.TrimSpace(in.Search),
		// The limit+1 peek: one row beyond the page proves a next page exists without a second
		// count, and it is dropped before the caller ever sees it.
		RowLimit: limit + 1,
	}
	if in.Cursor != "" {
		cursorName, cursorID, err := decodeCursor(in.Cursor)
		if err != nil {
			return ListResult{}, err
		}
		params.AfterName = cursorName
		params.AfterID = cursorID
	}

	rows, err := queries.AdminListCustomers(ctx, params)
	if err != nil {
		return ListResult{}, fmt.Errorf("listing customers: %w", err)
	}

	total, err := queries.AdminCountCustomers(ctx, params.Search)
	if err != nil {
		return ListResult{}, fmt.Errorf("counting customers: %w", err)
	}

	result := ListResult{Total: total, Items: make([]ListItem, 0, limit)}
	hasMore := int32(len(rows)) > limit
	if hasMore {
		rows = rows[:limit]
	}

	for _, row := range rows {
		standing, err := ParseStanding(row.Standing)
		if err != nil {
			return ListResult{}, err
		}
		item := ListItem{
			ID:                 row.ID,
			Name:               row.Name,
			MaskedPhone:        MaskPhone(row.Phone),
			JoinedAt:           row.JoinedAt.Time,
			Status:             standing,
			TotalBookings:      row.TotalBookings,
			LifetimeValuePaise: row.LifetimeValuePaise,
			// The list shows the loud flags; refunds are a profile-level fact, so the list
			// derives what it has and the profile derives the rest.
			Flags: deriveFlags(standing, row.TotalBookings, row.CancelledBookings, row.LifetimeValuePaise, 0),
		}
		if row.LastBookingAt.Valid {
			lastBookingAt := row.LastBookingAt.Time
			item.LastBookingAt = &lastBookingAt
		}
		result.Items = append(result.Items, item)
	}

	if hasMore && len(result.Items) > 0 {
		last := result.Items[len(result.Items)-1]
		result.NextCursor = encodeCursor(last.Name, last.ID)
	}
	return result, nil
}

func encodeCursor(name string, customerID uuid.UUID) string {
	// The id leads because it is fixed-width; the name may contain any character.
	raw := customerID.String() + "|" + name
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeCursor(cursor string) (name string, customerID uuid.UUID, err error) {
	raw, err := base64.RawURLEncoding.DecodeString(cursor)
	if err != nil {
		return "", uuid.Nil, ErrInvalidCursor
	}
	parts := strings.SplitN(string(raw), "|", 2)
	if len(parts) != 2 {
		return "", uuid.Nil, ErrInvalidCursor
	}
	customerID, err = uuid.Parse(parts[0])
	if err != nil {
		return "", uuid.Nil, ErrInvalidCursor
	}
	return parts[1], customerID, nil
}
