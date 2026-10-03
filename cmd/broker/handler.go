// ============================================================================
//  WRITE YOUR BROKER LOGIC HERE
// ----------------------------------------------------------------------------
//  MisterMime broker policy, in the utopia-php Handler style: each method
//  receives a decoded packet and returns a decision packet (or performs
//  delivery). The MQTT wire is owned by internal/mqtt — you should only edit
//  this file. Add token auth, topic ACLs, server-stamped identity, durability
//  and offline queueing in the methods below.
// ============================================================================
package main

import (
	"log"

	"github.com/ArnabChatterjee20k/MisterMime/internal/mqtt"
)

type Broker struct {
	log *log.Logger
}

// --- connection --------------------------------------------------------------
// Accept every client. Refuse when the password / v5 auth-data is "deny"
// (a test hook, mirrored from the reference server). Real token auth +
// identity mapping will live here.
func (b *Broker) OnConnect(c *mqtt.Connect, conn *mqtt.Connection) mqtt.Packet {
	if c.Password == "deny" || c.AuthData == "deny" {
		b.log.Printf("refuse %s: not authorized", c.ClientID)
		return mqtt.Refuse(mqtt.ReasonNotAuthorized)
	}
	conn.Identity = c.ClientID // opaque app state
	b.log.Printf("connect %s v%d", orAnon(c.ClientID), c.ProtocolLevel)
	return mqtt.Accept()
}

// v5 enhanced re-authentication.
func (b *Broker) OnAuthenticate(a *mqtt.Auth, conn *mqtt.Connection) mqtt.Packet {
	return mqtt.AuthSuccess(a.Method)
}

// --- subscriptions -----------------------------------------------------------
// Grant the requested QoS for every filter. Topic ACL goes here: Grant() to
// allow, Deny(reason) to refuse a specific filter.
func (b *Broker) OnSubscribe(s *mqtt.Subscribe, conn *mqtt.Connection) *mqtt.Suback {
	ack := mqtt.NewSuback(s.PacketID)
	for _, f := range s.Filters {
		ack.Grant(f.QoS)
		b.log.Printf("subscribe %s -> %s (qos %d)", conn.ClientID, f.Topic, f.QoS)
	}
	return ack
}

func (b *Broker) OnUnsubscribe(u *mqtt.Unsubscribe, conn *mqtt.Connection) *mqtt.Unsuback {
	ack := mqtt.NewUnsuback(u.PacketID)
	for range u.Filters {
		ack.Success()
	}
	return ack
}

// --- delivery ----------------------------------------------------------------
// Fan each PUBLISH out to the matched subscribers, then ack QoS 1 to the sender.
// The Server has already matched `subscribers` for you.
//
//  >>> DURABILITY HOOK <<<
//  This is where the SQLite log + offline queue will go: persist the message
//  BEFORE delivery, deliver to online subscribers, and queue it for any that are
//  offline so a later SessionStart drain can replay it.
func (b *Broker) OnPublish(p *mqtt.Publish, conn *mqtt.Connection, subscribers []*mqtt.Connection) {
	for _, sub := range subscribers {
		sub.Publish(p.Topic, p.Payload, mqtt.PublishOpts{
			QoS:           0,               // deliver at QoS 0 for now
			RawProperties: p.RawProperties, // forward v5 properties unchanged
		})
	}
	if p.QoS == 1 {
		conn.Puback(p.PacketID)
	}
	b.log.Printf("publish %s (%db) -> %d sub(s)", p.Topic, len(p.Payload), len(subscribers))
}

func (b *Broker) OnPuback(p *mqtt.Puback, conn *mqtt.Connection) {
	// QoS 1 delivery acks will land here once we deliver downstream at QoS 1.
}

func (b *Broker) OnDisconnect(d *mqtt.Disconnect, conn *mqtt.Connection) {
	b.log.Printf("disconnect %s", conn.ClientID)
}

func orAnon(id string) string {
	if id == "" {
		return "(anon)"
	}
	return id
}
