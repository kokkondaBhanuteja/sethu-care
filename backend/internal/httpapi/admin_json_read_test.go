package httpapi_test

import "testing"

// Typed readers for a decoded JSON body. They exist because `value, _ := body["x"].(string)` hides
// two different failures behind one zero value — the field being absent and the field being the
// wrong type — and the linter rightly refuses the discarded assertion. Each reader fails the test
// with the field name, so an assertion that goes red says which field was wrong.

func stringField(t *testing.T, body map[string]any, field string) string {
	t.Helper()
	value, ok := body[field].(string)
	if !ok {
		t.Fatalf("%s: got %v, want a string", field, body[field])
	}
	return value
}

func boolField(t *testing.T, body map[string]any, field string) bool {
	t.Helper()
	value, ok := body[field].(bool)
	if !ok {
		t.Fatalf("%s: got %v, want a bool", field, body[field])
	}
	return value
}

func numberField(t *testing.T, body map[string]any, field string) float64 {
	t.Helper()
	value, ok := body[field].(float64)
	if !ok {
		t.Fatalf("%s: got %v, want a number", field, body[field])
	}
	return value
}

func objectField(t *testing.T, body map[string]any, field string) map[string]any {
	t.Helper()
	value, ok := body[field].(map[string]any)
	if !ok {
		t.Fatalf("%s: got %v, want an object", field, body[field])
	}
	return value
}

func arrayField(t *testing.T, body map[string]any, field string) []any {
	t.Helper()
	value, ok := body[field].([]any)
	if !ok {
		t.Fatalf("%s: got %v, want an array", field, body[field])
	}
	return value
}

// objectAt reads one element of a decoded JSON array as an object.
func objectAt(t *testing.T, values []any, index int, what string) map[string]any {
	t.Helper()
	if index >= len(values) {
		t.Fatalf("%s: wanted element %d, got only %d", what, index, len(values))
	}
	value, ok := values[index].(map[string]any)
	if !ok {
		t.Fatalf("%s[%d]: got %v, want an object", what, index, values[index])
	}
	return value
}

// containsString reports whether a decoded JSON array holds the given string.
func containsString(values []any, want string) bool {
	for _, value := range values {
		if text, ok := value.(string); ok && text == want {
			return true
		}
	}
	return false
}

// assertRoughly compares a decoded JSON number against a want within a tolerance, so a repeating
// fraction does not have to be spelled out to the last digit.
func assertRoughly(t *testing.T, body map[string]any, field string, want float64) {
	t.Helper()
	number := numberField(t, body, field)
	if number < want-0.01 || number > want+0.01 {
		t.Errorf("%s: got %v, want ~%v", field, number, want)
	}
}
