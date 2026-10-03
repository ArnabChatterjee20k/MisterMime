package mqtt

import (
	"io"
	"log"
	"net"
	"testing"
	"time"
)

func TestMatches(t *testing.T) {
	s := &Server{}
	cases := []struct {
		filter, topic string
		want          bool
	}{
		{"agents/dev/inbox", "agents/dev/inbox", true},
		{"agents/+/inbox", "agents/dev/inbox", true},
		{"agents/+/inbox", "agents/dev/status", false},
		{"agents/#", "agents/dev/inbox", true},
		{"team/+/tasks", "team/app/tasks", true},
		{"#", "anything/goes/here", true},
		{"a/b", "a/b/c", false},
		{"a/b/c", "a/b", false},
		{"agents/dev", "agents/dev/inbox", false},
	}
	for _, c := range cases {
		if got := s.matches(c.filter, c.topic); got != c.want {
			t.Errorf("matches(%q, %q) = %v, want %v", c.filter, c.topic, got, c.want)
		}
	}
}

type testHandler struct{}

func (testHandler) OnConnect(c *Connect, conn *Connection) Packet { return Accept() }
func (testHandler) OnAuthenticate(a *Auth, conn *Connection) Packet { return AuthSuccess(a.Method) }
func (testHandler) OnSubscribe(s *Subscribe, conn *Connection) *Suback {
	ack := NewSuback(s.PacketID)
	for range s.Filters {
		ack.Grant(1)
	}
	return ack
}
func (testHandler) OnUnsubscribe(u *Unsubscribe, conn *Connection) *Unsuback {
	ack := NewUnsuback(u.PacketID)
	for range u.Filters {
		ack.Success()
	}
	return ack
}
func (testHandler) OnPublish(p *Publish, conn *Connection, subs []*Connection) {
	for _, sub := range subs {
		sub.Publish(p.Topic, p.Payload, PublishOpts{QoS: 0, RawProperties: p.RawProperties})
	}
	if p.QoS == 1 {
		conn.Puback(p.PacketID)
	}
}
func (testHandler) OnPuback(*Puback, *Connection)     {}
func (testHandler) OnDisconnect(*Disconnect, *Connection) {}

func connectPkt(clientID string) []byte {
	var b []byte
	b = append(b, encodeString("MQTT")...)
	b = append(b, 0x05, 0x02)
	b = append(b, 0x00, 0x3c)
	b = append(b, 0x00)
	b = append(b, encodeString(clientID)...)
	return buildPacket(pCONNECT<<4, b)
}

func subscribePkt(id uint16, topic string, qos byte) []byte {
	var b []byte
	b = append(b, byte(id>>8), byte(id))
	b = append(b, 0x00)
	b = append(b, encodeString(topic)...)
	b = append(b, qos)
	return buildPacket(pSUBSCRIBE<<4|0x02, b)
}

func readPacket(t *testing.T, c net.Conn) (byte, byte, []byte) {
	t.Helper()
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	hdr := make([]byte, 1)
	if _, err := io.ReadFull(c, hdr); err != nil {
		t.Fatalf("read fixed header: %v", err)
	}
	m, val := 1, 0
	for {
		bb := make([]byte, 1)
		if _, err := io.ReadFull(c, bb); err != nil {
			t.Fatalf("read remaining length: %v", err)
		}
		val += int(bb[0]&0x7f) * m
		if bb[0]&0x80 == 0 {
			break
		}
		m *= 128
	}
	body := make([]byte, val)
	if _, err := io.ReadFull(c, body); err != nil {
		t.Fatalf("read body: %v", err)
	}
	return hdr[0] >> 4, hdr[0] & 0x0f, body
}

func TestServerPublishDelivery(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	s := NewServer(testHandler{}, Options{Logger: log.New(io.Discard, "", 0)})
	go s.Serve(ln)
	addr := ln.Addr().String()

	sub, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	sub.Write(connectPkt("sub"))
	readPacket(t, sub)
	sub.Write(subscribePkt(1, "agents/dev/inbox", 1))
	readPacket(t, sub)

	pub, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer pub.Close()
	pub.Write(connectPkt("pub"))
	readPacket(t, pub)
	pub.Write(encodePublish("agents/dev/inbox", []byte("payload"), PublishOpts{QoS: 0}, 5))

	typ, flags, body := readPacket(t, sub)
	if typ != pPUBLISH {
		t.Fatalf("subscriber got type %d, want PUBLISH", typ)
	}
	p := parsePublish(flags, body, 5)
	if p.Topic != "agents/dev/inbox" {
		t.Errorf("delivered topic = %q", p.Topic)
	}
	if string(p.Payload) != "payload" {
		t.Errorf("delivered payload = %q", p.Payload)
	}
}

func TestServerNoDeliveryOnTopicMismatch(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	s := NewServer(testHandler{}, Options{Logger: log.New(io.Discard, "", 0)})
	go s.Serve(ln)
	addr := ln.Addr().String()

	sub, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	sub.Write(connectPkt("sub"))
	readPacket(t, sub)
	sub.Write(subscribePkt(1, "agents/dev/inbox", 1))
	readPacket(t, sub)

	pub, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer pub.Close()
	pub.Write(connectPkt("pub"))
	readPacket(t, pub)
	pub.Write(encodePublish("agents/other/inbox", []byte("nope"), PublishOpts{QoS: 0}, 5))

	_ = sub.SetReadDeadline(time.Now().Add(500 * time.Millisecond))
	hdr := make([]byte, 1)
	if _, err := io.ReadFull(sub, hdr); err == nil {
		t.Fatalf("subscriber received a packet it should not have")
	}
}
