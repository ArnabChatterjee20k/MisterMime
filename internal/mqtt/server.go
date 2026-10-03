// MQTT 5.0 broker core — TCP transport, stream framing, subscription registry,
// and dispatch to your Handler. Mirrors the utopia-php design: the Server owns
// the wire and the subscription table; your Handler decides policy.
package mqtt

import (
	"bufio"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"sync"
)

// Handler is the whole policy surface. Implement it in ../handler.go.
type Handler interface {
	OnConnect(*Connect, *Connection) Packet          // -> *Connack (or *Auth challenge)
	OnAuthenticate(*Auth, *Connection) Packet        // -> *Auth (or *Connack)
	OnSubscribe(*Subscribe, *Connection) *Suback     // grant/deny per filter
	OnUnsubscribe(*Unsubscribe, *Connection) *Unsuback
	OnPublish(*Publish, *Connection, []*Connection)  // fan out + ack yourself
	OnPuback(*Puback, *Connection)
	OnDisconnect(*Disconnect, *Connection) // disconnect may be nil (socket dropped)
}

// Connection is the per-client handle passed to every handler method. It carries
// transport state and an opaque Identity the library never reads.
type Connection struct {
	netConn    net.Conn
	Protocol   byte // negotiated on CONNECT (4 = v3.1.1, 5 = v5)
	CleanStart bool
	KeepAlive  uint16
	ClientID   string
	Identity   interface{} // opaque application state for your handler
	Prefix     string      // isolation key (available to your matcher/ACL)

	mu       sync.Mutex
	alive    bool
	notified bool
}

func (c *Connection) send(b []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.alive {
		_, _ = c.netConn.Write(b)
	}
}

// Publish delivers a PUBLISH to this client.
func (c *Connection) Publish(topic string, payload []byte, o PublishOpts) {
	c.send(encodePublish(topic, payload, o, c.Protocol))
}

// Puback acknowledges an inbound QoS 1 PUBLISH back to this client.
func (c *Connection) Puback(packetID uint16) { c.send(encodePuback(packetID, 0, c.Protocol)) }

// Disconnect closes the connection.
func (c *Connection) Disconnect() {
	c.mu.Lock()
	c.alive = false
	c.mu.Unlock()
	_ = c.netConn.Close()
}

type subscription struct {
	filter string
	qos    byte
}

// Options configures a Server.
type Options struct {
	Addr   string // listen address, default ":1883"
	Logger *log.Logger
}

type Server struct {
	handler Handler
	addr    string
	logger  *log.Logger

	mu   sync.Mutex
	subs map[*Connection][]subscription
}

func NewServer(h Handler, opt Options) *Server {
	if opt.Addr == "" {
		opt.Addr = ":1883"
	}
	if opt.Logger == nil {
		opt.Logger = log.New(os.Stdout, "", log.LstdFlags)
	}
	return &Server{
		handler: h,
		addr:    opt.Addr,
		logger:  opt.Logger,
		subs:    map[*Connection][]subscription{},
	}
}

func (s *Server) Start() error {
	ln, err := net.Listen("tcp", s.addr)
	if err != nil {
		return err
	}
	return s.Serve(ln)
}

func (s *Server) Serve(ln net.Listener) error {
	s.logger.Printf("mqtt5 broker listening on %s", ln.Addr())
	for {
		nc, err := ln.Accept()
		if err != nil {
			return err
		}
		go s.handleConn(nc)
	}
}

// matches implements +/# wildcard rules (same as the reference server).
func (s *Server) matches(filter, topic string) bool {
	f := split(filter)
	t := split(topic)
	for i := 0; i < len(f); i++ {
		if f[i] == "#" {
			return true
		}
		if i >= len(t) {
			return false
		}
		if f[i] != "+" && f[i] != t[i] {
			return false
		}
	}
	return len(f) == len(t)
}

func (s *Server) subscribersFor(topic string) []*Connection {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []*Connection
	for conn, filters := range s.subs {
		for _, sub := range filters {
			if s.matches(sub.filter, topic) {
				out = append(out, conn)
				break
			}
		}
	}
	return out
}

func (s *Server) handleConn(nc net.Conn) {
	conn := &Connection{netConn: nc, Protocol: 4, alive: true}
	defer s.cleanup(conn, nil)

	r := bufio.NewReader(nc)
	for {
		first, err := r.ReadByte()
		if err != nil {
			return
		}
		remLen, err := readRemainingLength(r)
		if err != nil {
			return
		}
		body := make([]byte, remLen)
		if _, err := io.ReadFull(r, body); err != nil {
			return
		}
		if !s.dispatch(conn, first>>4, first&0x0f, body) {
			return
		}
	}
}

func (s *Server) cleanup(conn *Connection, d *Disconnect) {
	conn.mu.Lock()
	conn.alive = false
	already := conn.notified
	conn.notified = true
	conn.mu.Unlock()

	s.mu.Lock()
	delete(s.subs, conn)
	s.mu.Unlock()

	if !already {
		defer func() { _ = recover() }()
		s.handler.OnDisconnect(d, conn)
	}
}

// dispatch handles one packet. Returns false to drop the connection.
func (s *Server) dispatch(conn *Connection, typ, flags byte, body []byte) (ok bool) {
	defer func() {
		if e := recover(); e != nil {
			s.logger.Printf("parse error: %v", e)
			ok = false
		}
	}()

	switch typ {
	case pCONNECT:
		p := parseConnect(body)
		conn.Protocol = p.ProtocolLevel
		conn.CleanStart = p.CleanStart
		conn.KeepAlive = p.KeepAlive
		conn.ClientID = p.ClientID
		res := s.handler.OnConnect(p, conn)
		conn.send(res.Encode(conn.Protocol))
		if ck, isConnack := res.(*Connack); isConnack && ck.Reason != 0 {
			conn.Disconnect()
			return false
		}
	case pAUTH:
		res := s.handler.OnAuthenticate(parseAuth(body), conn)
		conn.send(res.Encode(conn.Protocol))
	case pSUBSCRIBE:
		p := parseSubscribe(body, conn.Protocol)
		res := s.handler.OnSubscribe(p, conn)
		s.mu.Lock()
		list := s.subs[conn]
		for i, f := range p.Filters {
			if i < len(res.Reasons) && res.Reasons[i] < 0x80 {
				list = append(list, subscription{filter: f.Topic, qos: f.QoS})
			}
		}
		s.subs[conn] = list
		s.mu.Unlock()
		conn.send(res.Encode(conn.Protocol))
	case pUNSUBSCRIBE:
		p := parseUnsubscribe(body, conn.Protocol)
		res := s.handler.OnUnsubscribe(p, conn)
		s.mu.Lock()
		kept := s.subs[conn][:0]
		for _, sub := range s.subs[conn] {
			if !contains(p.Filters, sub.filter) {
				kept = append(kept, sub)
			}
		}
		s.subs[conn] = kept
		s.mu.Unlock()
		conn.send(res.Encode(conn.Protocol))
	case pPUBLISH:
		p := parsePublish(flags, body, conn.Protocol)
		s.handler.OnPublish(p, conn, s.subscribersFor(p.Topic))
	case pPUBACK:
		s.handler.OnPuback(parsePuback(body), conn)
	case pPINGREQ:
		conn.send(pingresp)
	case pDISCONNECT:
		d := parseDisconnect(body, conn.Protocol)
		conn.mu.Lock()
		conn.notified = true
		conn.mu.Unlock()
		func() { defer func() { _ = recover() }(); s.handler.OnDisconnect(d, conn) }()
		conn.Disconnect()
		return false
	default:
		s.logger.Printf("unhandled packet type %d", typ)
	}
	return true
}

// readRemainingLength decodes the fixed-header variable byte integer.
func readRemainingLength(r *bufio.Reader) (int, error) {
	m, val := 1, 0
	for i := 0; i < 4; i++ {
		b, err := r.ReadByte()
		if err != nil {
			return 0, err
		}
		val += int(b&0x7f) * m
		if b&0x80 == 0 {
			return val, nil
		}
		m *= 128
	}
	return 0, fmt.Errorf("malformed remaining length")
}

func split(s string) []string {
	out := []string{}
	start := 0
	for i := 0; i < len(s); i++ {
		if s[i] == '/' {
			out = append(out, s[start:i])
			start = i + 1
		}
	}
	return append(out, s[start:])
}

func contains(ss []string, v string) bool {
	for _, s := range ss {
		if s == v {
			return true
		}
	}
	return false
}
