// MQTT 5.0 packets — parse inbound control packets into structs, and build the
// decision packets your handler returns. Part of the wire layer; edit
// ../handler.go for logic, not this file.
package mqtt

import "encoding/binary"

// Reason codes (subset).
const (
	ReasonSuccess               byte = 0x00
	ReasonGrantedQoS0           byte = 0x00
	ReasonGrantedQoS1           byte = 0x01
	ReasonGrantedQoS2           byte = 0x02
	ReasonNoSubscriptionExisted byte = 0x11
	ReasonAuthContinue          byte = 0x18
	ReasonUnspecifiedError      byte = 0x80
	ReasonNotAuthorized         byte = 0x87
)

// Packet is anything the server can encode and send (decision packets).
type Packet interface {
	Encode(level byte) []byte
}

// ---------- inbound structs --------------------------------------------------
type Will struct {
	Topic   string
	Payload []byte
	QoS     byte
	Retain  bool
}

type Connect struct {
	ProtocolLevel  byte
	ClientID       string
	CleanStart     bool
	KeepAlive      uint16
	Username       string
	Password       string
	Will           *Will
	Properties     map[byte]interface{}
	UserProperties [][2]string
	AuthMethod     string
	AuthData       string
}

type Publish struct {
	Topic          string
	Payload        []byte
	QoS            byte
	Dup            bool
	Retain         bool
	PacketID       uint16
	Properties     map[byte]interface{}
	UserProperties [][2]string
	RawProperties  []byte // length-prefixed block, ready to forward unchanged
}

type Filter struct {
	Topic             string
	QoS               byte
	NoLocal           bool
	RetainAsPublished bool
	RetainHandling    byte
}

type Subscribe struct {
	PacketID uint16
	Filters  []Filter
}

type Unsubscribe struct {
	PacketID uint16
	Filters  []string
}

type Puback struct {
	PacketID uint16
	Reason   byte
}

type Disconnect struct {
	Reason     byte
	Properties map[byte]interface{}
}

// ---------- inbound parse ----------------------------------------------------
func parseConnect(body []byte) *Connect {
	r := &reader{b: body}
	r.str() // protocol name "MQTT"
	level := r.u8()
	flags := r.u8()
	keepAlive := r.u16()
	c := &Connect{ProtocolLevel: level, CleanStart: flags&0x02 != 0, KeepAlive: keepAlive}
	if level >= 5 {
		props, user, _ := parseProperties(r)
		c.Properties, c.UserProperties = props, user
		if v, ok := props[PropAuthMethod]; ok {
			c.AuthMethod = v.(string)
		}
		if v, ok := props[PropAuthData]; ok {
			c.AuthData = string(v.([]byte))
		}
	}
	c.ClientID = r.str()
	if flags&0x04 != 0 { // will
		if level >= 5 {
			parseProperties(r) // will properties (ignored for now)
		}
		c.Will = &Will{Topic: r.str(), Payload: r.bin(), QoS: (flags >> 3) & 0x03, Retain: flags&0x20 != 0}
	}
	if flags&0x80 != 0 {
		c.Username = r.str()
	}
	if flags&0x40 != 0 {
		c.Password = string(r.bin())
	}
	return c
}

func parsePublish(flags byte, body []byte, level byte) *Publish {
	r := &reader{b: body}
	p := &Publish{Dup: flags&0x08 != 0, QoS: (flags >> 1) & 0x03, Retain: flags&0x01 != 0}
	p.Topic = r.str()
	if p.QoS > 0 {
		p.PacketID = r.u16()
	}
	p.RawProperties = []byte{0x00}
	if level >= 5 {
		props, user, raw := parseProperties(r)
		p.Properties, p.UserProperties, p.RawProperties = props, user, raw
	}
	p.Payload = append([]byte(nil), r.rest()...)
	return p
}

func parseSubscribe(body []byte, level byte) *Subscribe {
	r := &reader{b: body}
	s := &Subscribe{PacketID: r.u16()}
	if level >= 5 {
		parseProperties(r)
	}
	for !r.atEnd() {
		topic := r.str()
		opt := r.u8()
		s.Filters = append(s.Filters, Filter{
			Topic: topic, QoS: opt & 0x03,
			NoLocal: opt&0x04 != 0, RetainAsPublished: opt&0x08 != 0,
			RetainHandling: (opt >> 4) & 0x03,
		})
	}
	return s
}

func parseUnsubscribe(body []byte, level byte) *Unsubscribe {
	r := &reader{b: body}
	u := &Unsubscribe{PacketID: r.u16()}
	if level >= 5 {
		parseProperties(r)
	}
	for !r.atEnd() {
		u.Filters = append(u.Filters, r.str())
	}
	return u
}

func parsePuback(body []byte) *Puback {
	p := &Puback{PacketID: binary.BigEndian.Uint16(body)}
	if len(body) > 2 {
		p.Reason = body[2]
	}
	return p
}

func parseAuth(body []byte) *Auth {
	a := &Auth{}
	if len(body) > 0 {
		a.Reason = body[0]
		if len(body) > 1 {
			r := &reader{b: body, off: 1}
			props, _, _ := parseProperties(r)
			a.Properties = props
			if v, ok := props[PropAuthMethod]; ok {
				a.Method = v.(string)
			}
			if v, ok := props[PropAuthData]; ok {
				a.Data = v.([]byte)
			}
		}
	}
	return a
}

func parseDisconnect(body []byte, level byte) *Disconnect {
	d := &Disconnect{}
	if len(body) > 0 {
		d.Reason = body[0]
		if level >= 5 && len(body) > 1 {
			r := &reader{b: body, off: 1}
			props, _, _ := parseProperties(r)
			d.Properties = props
		}
	}
	return d
}

// ---------- outbound decision packets ----------------------------------------
type Connack struct {
	Reason         byte
	SessionPresent bool
	Properties     map[byte]interface{}
	User           [][2]string
}

func Accept() *Connack             { return &Connack{Reason: ReasonSuccess} }
func Refuse(reason byte) *Connack  { return &Connack{Reason: reason} }

func (c *Connack) Encode(level byte) []byte {
	sp := byte(0)
	if c.SessionPresent {
		sp = 1
	}
	if level >= 5 {
		body := []byte{sp, c.Reason}
		body = append(body, encodeProperties(c.Properties, c.User)...)
		return buildPacket(pCONNACK<<4, body)
	}
	rc := byte(0)
	if c.Reason != 0 {
		rc = 5 // v3.1.1 "not authorized"
	}
	return buildPacket(pCONNACK<<4, []byte{sp, rc})
}

type Suback struct {
	PacketID   uint16
	Reasons    []byte
	Properties map[byte]interface{}
}

func NewSuback(packetID uint16) *Suback       { return &Suback{PacketID: packetID} }
func (s *Suback) Grant(qos byte) *Suback      { s.Reasons = append(s.Reasons, qos&0x03); return s }
func (s *Suback) Deny(reason byte) *Suback    { s.Reasons = append(s.Reasons, reason); return s }

func (s *Suback) Encode(level byte) []byte {
	var id [2]byte
	binary.BigEndian.PutUint16(id[:], s.PacketID)
	body := append([]byte{}, id[:]...)
	if level >= 5 {
		body = append(body, encodeProperties(s.Properties, nil)...)
	}
	body = append(body, s.Reasons...)
	return buildPacket(pSUBACK<<4, body)
}

type Unsuback struct {
	PacketID   uint16
	Reasons    []byte
	Properties map[byte]interface{}
}

func NewUnsuback(packetID uint16) *Unsuback      { return &Unsuback{PacketID: packetID} }
func (u *Unsuback) Success() *Unsuback           { u.Reasons = append(u.Reasons, ReasonSuccess); return u }
func (u *Unsuback) Fail(reason byte) *Unsuback   { u.Reasons = append(u.Reasons, reason); return u }

func (u *Unsuback) Encode(level byte) []byte {
	var id [2]byte
	binary.BigEndian.PutUint16(id[:], u.PacketID)
	if level >= 5 {
		body := append([]byte{}, id[:]...)
		body = append(body, encodeProperties(u.Properties, nil)...)
		body = append(body, u.Reasons...)
		return buildPacket(pUNSUBACK<<4, body)
	}
	return buildPacket(pUNSUBACK<<4, id[:]) // v3.1.1 UNSUBACK is packet id only
}

// Auth serves both as parsed inbound and as an outbound decision.
type Auth struct {
	Reason     byte
	Method     string
	Data       []byte
	Properties map[byte]interface{}
}

func AuthSuccess(method string) *Auth               { return &Auth{Reason: ReasonSuccess, Method: method} }
func AuthChallenge(method string, data []byte) *Auth { return &Auth{Reason: ReasonAuthContinue, Method: method, Data: data} }

func (a *Auth) Encode(level byte) []byte {
	props := map[byte]interface{}{}
	if a.Method != "" {
		props[PropAuthMethod] = a.Method
	}
	if len(a.Data) > 0 {
		props[PropAuthData] = a.Data
	}
	body := append([]byte{a.Reason}, encodeProperties(props, nil)...)
	return buildPacket(pAUTH<<4, body)
}

// ---------- raw outbound helpers (used by Connection) ------------------------
func encodePuback(id uint16, reason byte, level byte) []byte {
	var b [2]byte
	binary.BigEndian.PutUint16(b[:], id)
	if level >= 5 && reason != 0 {
		body := append(b[:], reason)
		body = append(body, encodeProperties(nil, nil)...)
		return buildPacket(pPUBACK<<4, body)
	}
	return buildPacket(pPUBACK<<4, b[:])
}

// PublishOpts controls an outbound PUBLISH.
type PublishOpts struct {
	QoS           byte
	Dup           bool
	Retain        bool
	PacketID      uint16
	RawProperties []byte // length-prefixed v5 property block to forward, or nil
}

func encodePublish(topic string, payload []byte, o PublishOpts, level byte) []byte {
	flags := byte(pPUBLISH << 4)
	if o.Dup {
		flags |= 0x08
	}
	flags |= (o.QoS & 0x03) << 1
	if o.Retain {
		flags |= 0x01
	}
	body := encodeString(topic)
	if o.QoS > 0 {
		var id [2]byte
		binary.BigEndian.PutUint16(id[:], o.PacketID)
		body = append(body, id[:]...)
	}
	if level >= 5 {
		if len(o.RawProperties) > 0 {
			body = append(body, o.RawProperties...)
		} else {
			body = append(body, 0x00)
		}
	}
	body = append(body, payload...)
	return buildPacket(flags, body)
}

var pingresp = []byte{pPINGRESP << 4, 0x00}
