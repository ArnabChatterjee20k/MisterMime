package mqtt

import (
	"bytes"
	"reflect"
	"testing"
)

func decodeFixed(t *testing.T, pkt []byte) (byte, byte, []byte) {
	t.Helper()
	first := pkt[0]
	r := &reader{b: pkt, off: 1}
	n := r.varint()
	return first >> 4, first & 0x0f, pkt[r.off : r.off+n]
}

func TestPublishRoundTrip(t *testing.T) {
	user := [][2]string{{"sender", "planner"}, {"intent", "delegate"}}
	raw := encodeProperties(nil, user)

	pkt := encodePublish("team/app/tasks", []byte("do the thing"), PublishOpts{QoS: 1, PacketID: 7, RawProperties: raw}, 5)

	typ, flags, body := decodeFixed(t, pkt)
	if typ != pPUBLISH {
		t.Fatalf("type = %d, want %d", typ, pPUBLISH)
	}
	p := parsePublish(flags, body, 5)

	if p.Topic != "team/app/tasks" {
		t.Errorf("topic = %q", p.Topic)
	}
	if string(p.Payload) != "do the thing" {
		t.Errorf("payload = %q", p.Payload)
	}
	if p.QoS != 1 {
		t.Errorf("qos = %d", p.QoS)
	}
	if p.PacketID != 7 {
		t.Errorf("packetID = %d", p.PacketID)
	}
	if !reflect.DeepEqual(p.UserProperties, user) {
		t.Errorf("user properties = %v want %v", p.UserProperties, user)
	}
	if !bytes.Equal(p.RawProperties, raw) {
		t.Errorf("raw properties = %v want %v", p.RawProperties, raw)
	}
}

func TestPublishQoS0NoPacketID(t *testing.T) {
	pkt := encodePublish("agents/dev/inbox", []byte("hi"), PublishOpts{QoS: 0}, 5)
	_, flags, body := decodeFixed(t, pkt)
	p := parsePublish(flags, body, 5)

	if p.QoS != 0 {
		t.Errorf("qos = %d", p.QoS)
	}
	if p.PacketID != 0 {
		t.Errorf("packetID = %d, want 0", p.PacketID)
	}
	if p.Topic != "agents/dev/inbox" || string(p.Payload) != "hi" {
		t.Errorf("topic/payload = %q/%q", p.Topic, p.Payload)
	}
}

func TestSubscribeParse(t *testing.T) {
	var body []byte
	body = append(body, 0x00, 0x2a)
	body = append(body, 0x00)
	body = append(body, encodeString("team/app/tasks")...)
	body = append(body, 0x01)

	s := parseSubscribe(body, 5)
	if s.PacketID != 42 {
		t.Errorf("packetID = %d", s.PacketID)
	}
	if len(s.Filters) != 1 {
		t.Fatalf("filters = %d", len(s.Filters))
	}
	if s.Filters[0].Topic != "team/app/tasks" || s.Filters[0].QoS != 1 {
		t.Errorf("filter = %+v", s.Filters[0])
	}
}

func TestUnsubscribeParse(t *testing.T) {
	var body []byte
	body = append(body, 0x00, 0x05)
	body = append(body, 0x00)
	body = append(body, encodeString("agents/dev/inbox")...)

	u := parseUnsubscribe(body, 5)
	if u.PacketID != 5 {
		t.Errorf("packetID = %d", u.PacketID)
	}
	if len(u.Filters) != 1 || u.Filters[0] != "agents/dev/inbox" {
		t.Errorf("filters = %v", u.Filters)
	}
}

func TestConnackEncode(t *testing.T) {
	if got, want := Accept().Encode(5), []byte{0x20, 0x03, 0x00, 0x00, 0x00}; !bytes.Equal(got, want) {
		t.Errorf("accept v5 = %v want %v", got, want)
	}
	if got, want := Refuse(ReasonNotAuthorized).Encode(5), []byte{0x20, 0x03, 0x00, 0x87, 0x00}; !bytes.Equal(got, want) {
		t.Errorf("refuse v5 = %v want %v", got, want)
	}
	if got, want := Accept().Encode(4), []byte{0x20, 0x02, 0x00, 0x00}; !bytes.Equal(got, want) {
		t.Errorf("accept v3 = %v want %v", got, want)
	}
}

func TestConnectParse(t *testing.T) {
	var body []byte
	body = append(body, encodeString("MQTT")...)
	body = append(body, 0x05)
	body = append(body, 0xC2)
	body = append(body, 0x00, 0x3c)
	body = append(body, 0x00)
	body = append(body, encodeString("agent-1")...)
	body = append(body, encodeString("user")...)
	body = append(body, encodeBinary([]byte("deny"))...)

	c := parseConnect(body)
	if c.ProtocolLevel != 5 {
		t.Errorf("level = %d", c.ProtocolLevel)
	}
	if c.ClientID != "agent-1" {
		t.Errorf("clientID = %q", c.ClientID)
	}
	if !c.CleanStart {
		t.Errorf("cleanStart = false")
	}
	if c.Username != "user" {
		t.Errorf("username = %q", c.Username)
	}
	if c.Password != "deny" {
		t.Errorf("password = %q", c.Password)
	}
}

func TestSubackEncode(t *testing.T) {
	ack := NewSuback(42).Grant(1).Deny(ReasonNotAuthorized)
	got := ack.Encode(5)
	want := []byte{0x90, 0x05, 0x00, 0x2a, 0x00, 0x01, 0x87}
	if !bytes.Equal(got, want) {
		t.Errorf("suback = %v want %v", got, want)
	}
}
