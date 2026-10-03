// MQTT 5.0 wire codec — low-level read/write primitives + property coding.
// This file OWNS THE BYTES. You should not need to edit it to add broker logic;
// write your policy in ../handler.go instead.
package mqtt

import (
	"encoding/binary"
	"fmt"
)

// Control packet types (high nibble of the fixed header byte).
const (
	pCONNECT     = 1
	pCONNACK     = 2
	pPUBLISH     = 3
	pPUBACK      = 4
	pSUBSCRIBE   = 8
	pSUBACK      = 9
	pUNSUBSCRIBE = 10
	pUNSUBACK    = 11
	pPINGREQ     = 12
	pPINGRESP    = 13
	pDISCONNECT  = 14
	pAUTH        = 15
)

// Property identifiers we reference by name.
const (
	PropAuthMethod byte = 0x15
	PropAuthData   byte = 0x16
	PropUser       byte = 0x26
)

// Value-type tags for each property identifier.
const (
	tByte = iota + 1
	tU16
	tU32
	tVarint
	tStr
	tBin
	tPair
)

var propType = map[byte]int{
	0x01: tByte, 0x02: tU32, 0x03: tStr, 0x08: tStr, 0x09: tBin,
	0x0b: tVarint, 0x11: tU32, 0x12: tStr, 0x13: tU16, 0x15: tStr,
	0x16: tBin, 0x17: tByte, 0x18: tU32, 0x19: tByte, 0x1a: tStr,
	0x1c: tStr, 0x1f: tStr, 0x21: tU16, 0x22: tU16, 0x23: tU16,
	0x24: tByte, 0x25: tByte, 0x26: tPair, 0x27: tU32, 0x28: tByte,
	0x29: tByte, 0x2a: tByte,
}

// reader is a cursor over a single packet body. Out-of-range reads panic; the
// server recovers per packet and closes the offending connection.
type reader struct {
	b   []byte
	off int
}

func (r *reader) u8() byte      { v := r.b[r.off]; r.off++; return v }
func (r *reader) u16() uint16   { v := binary.BigEndian.Uint16(r.b[r.off:]); r.off += 2; return v }
func (r *reader) u32() uint32   { v := binary.BigEndian.Uint32(r.b[r.off:]); r.off += 4; return v }
func (r *reader) rest() []byte  { return r.b[r.off:] }
func (r *reader) atEnd() bool   { return r.off >= len(r.b) }

func (r *reader) varint() int {
	m, val := 1, 0
	for {
		c := r.b[r.off]
		r.off++
		val += int(c&0x7f) * m
		if c&0x80 == 0 {
			return val
		}
		m *= 128
	}
}

func (r *reader) str() string {
	n := int(r.u16())
	s := string(r.b[r.off : r.off+n])
	r.off += n
	return s
}

func (r *reader) bin() []byte {
	n := int(r.u16())
	v := append([]byte(nil), r.b[r.off:r.off+n]...)
	r.off += n
	return v
}

// --- encoders ----------------------------------------------------------------
func encodeVarint(n int) []byte {
	out := []byte{}
	for {
		b := byte(n % 128)
		n /= 128
		if n > 0 {
			b |= 0x80
		}
		out = append(out, b)
		if n == 0 {
			return out
		}
	}
}

func encodeString(s string) []byte {
	out := make([]byte, 2+len(s))
	binary.BigEndian.PutUint16(out, uint16(len(s)))
	copy(out[2:], s)
	return out
}

func encodeBinary(b []byte) []byte {
	out := make([]byte, 2+len(b))
	binary.BigEndian.PutUint16(out, uint16(len(b)))
	copy(out[2:], b)
	return out
}

// buildPacket assembles fixed-header byte + remaining-length varint + body.
func buildPacket(typeAndFlags byte, body []byte) []byte {
	out := []byte{typeAndFlags}
	out = append(out, encodeVarint(len(body))...)
	return append(out, body...)
}

// --- MQTT 5 properties -------------------------------------------------------
// parseProperties decodes the standard property set so offsets advance, and
// returns the raw length-prefixed block so callers can re-emit it unchanged.
func parseProperties(r *reader) (map[byte]interface{}, [][2]string, []byte) {
	start := r.off
	n := r.varint()
	end := r.off + n
	props := map[byte]interface{}{}
	var user [][2]string
	for r.off < end {
		id := r.u8()
		switch propType[id] {
		case tByte:
			props[id] = r.u8()
		case tU16:
			props[id] = r.u16()
		case tU32:
			props[id] = r.u32()
		case tVarint:
			props[id] = r.varint()
		case tStr:
			props[id] = r.str()
		case tBin:
			props[id] = r.bin()
		case tPair:
			k := r.str()
			v := r.str()
			user = append(user, [2]string{k, v})
		default:
			panic(fmt.Sprintf("unknown property 0x%x", id))
		}
	}
	raw := append([]byte(nil), r.b[start:end]...)
	return props, user, raw
}

// encodeProperties builds a property block (with length prefix) from a map plus
// user properties. Empty -> a single 0x00 byte (valid "no properties").
func encodeProperties(props map[byte]interface{}, user [][2]string) []byte {
	body := []byte{}
	for id, val := range props {
		body = append(body, id)
		switch propType[id] {
		case tByte:
			body = append(body, val.(byte))
		case tU16:
			var b [2]byte
			binary.BigEndian.PutUint16(b[:], val.(uint16))
			body = append(body, b[:]...)
		case tU32:
			var b [4]byte
			binary.BigEndian.PutUint32(b[:], val.(uint32))
			body = append(body, b[:]...)
		case tVarint:
			body = append(body, encodeVarint(val.(int))...)
		case tStr:
			body = append(body, encodeString(val.(string))...)
		case tBin:
			body = append(body, encodeBinary(val.([]byte))...)
		}
	}
	for _, kv := range user {
		body = append(body, PropUser)
		body = append(body, encodeString(kv[0])...)
		body = append(body, encodeString(kv[1])...)
	}
	return append(encodeVarint(len(body)), body...)
}
