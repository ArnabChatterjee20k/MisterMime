// MisterMime broker — entrypoint. Wires the Broker handler to the MQTT 5 server.
//
//	go run ./cmd/broker                 # listen on :1883
//	MIME_BROKER_ADDR=:1884 go run ./cmd/broker
package main

import (
	"log"
	"os"

	"github.com/ArnabChatterjee20k/MisterMime/internal/mqtt"
)

func main() {
	addr := os.Getenv("MIME_BROKER_ADDR")
	if addr == "" {
		addr = ":1883"
	}
	logger := log.New(os.Stdout, "[broker] ", log.LstdFlags)

	server := mqtt.NewServer(&Broker{log: logger}, mqtt.Options{Addr: addr, Logger: logger})
	if err := server.Start(); err != nil {
		logger.Fatal(err)
	}
}
