package mqtt

import (
	"bytes"
	"reflect"
	"testing"
)

func TestVarintRoundTrip(t *testing.T) {
	for _, n := range []int{0, 1, 127, 128, 16383, 16384, 2097151, 2097152, 268435455} {
		enc := encodeVarint(n)
		r := &reader{b: enc}
		got := r.varint()
		if got != n {
			t.Errorf("varint %d: encoded %v, decoded %d", n, enc, got)
		}
		if r.off != len(enc) {
			t.Errorf("varint %d: consumed %d of %d bytes", n, r.off, len(enc))
		}
	}
}

func TestStringRoundTrip(t *testing.T) {
	for _, s := range []string{"", "x", "agents/dev/inbox", "unicode: café ☕"} {
		r := &reader{b: encodeString(s)}
		if got := r.str(); got != s {
			t.Errorf("string %q decoded as %q", s, got)
		}
	}
}

func TestBinaryRoundTrip(t *testing.T) {
	for _, b := range [][]byte{{}, {0x00}, []byte("secret"), {0xde, 0xad, 0xbe, 0xef}} {
		r := &reader{b: encodeBinary(b)}
		if got := r.bin(); !bytes.Equal(got, b) {
			t.Errorf("binary %v decoded as %v", b, got)
		}
	}
}

func TestPropertiesRoundTrip(t *testing.T) {
	props := map[byte]interface{}{
		PropAuthMethod: "token",
		PropAuthData:   []byte("secret"),
	}
	user := [][2]string{{"sender", "planner"}, {"thread", "compose-spec"}}

	enc := encodeProperties(props, user)
	gotProps, gotUser, raw := parseProperties(&reader{b: enc})

	if gotProps[PropAuthMethod] != "token" {
		t.Errorf("auth method: got %v", gotProps[PropAuthMethod])
	}
	if !bytes.Equal(gotProps[PropAuthData].([]byte), []byte("secret")) {
		t.Errorf("auth data: got %v", gotProps[PropAuthData])
	}
	if !reflect.DeepEqual(gotUser, user) {
		t.Errorf("user properties: got %v want %v", gotUser, user)
	}
	if !bytes.Equal(raw, enc) {
		t.Errorf("raw block: got %v want %v", raw, enc)
	}
}

func TestEmptyProperties(t *testing.T) {
	enc := encodeProperties(nil, nil)
	if !bytes.Equal(enc, []byte{0x00}) {
		t.Errorf("empty properties should be a single 0x00, got %v", enc)
	}
	props, user, _ := parseProperties(&reader{b: enc})
	if len(props) != 0 || len(user) != 0 {
		t.Errorf("empty block parsed to props=%v user=%v", props, user)
	}
}
