.PHONY: broker build vet run-broker tail send

# Build the broker binary into ./bin
build:
	go build -o bin/mime-broker ./cmd/broker

vet:
	go vet ./...

# Run the broker (defaults to :1883; override with ADDR=:1884)
broker run-broker:
	MIME_BROKER_ADDR=$(ADDR) go run ./cmd/broker

# Node helpers (BROKER overrides the mqtt url; AGENT the inbox)
tail:
	MIME_BROKER=$(BROKER) node src/cli.mjs tail $(AGENT)

send:
	MIME_BROKER=$(BROKER) node src/cli.mjs send $(AGENT) "$(MSG)"
