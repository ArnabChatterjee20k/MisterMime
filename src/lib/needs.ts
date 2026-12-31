import { HUMAN, type Envelope } from "./envelope";

// What waits for the human, worked out from the messages alone. The hub and the page both use it.

// How many of the newest messages the hub searches for requests that still wait for the human. That takes
// one request to Appwrite per 100 messages, so at most 10.
export const LOOK_BACK = 1000;

const WAITING: Envelope["intent"][] = ["ask", "needs_decision", "blocked"];
const QUOTE_LENGTH = 120;

const oneLine = (body: string) => body.replace(/\s+/g, " ").trim();
const quoteIn = (body: string) => body.match(/^> (.+)\n\n/)?.[1];
const quotes = (quote: string, body: string) =>
  quote === oneLine(body) || (quote.endsWith("…") && oneLine(body).startsWith(quote.slice(0, -1)));

// A reply on the thread answers everything its agent asked there before, unless it begins with a quote:
// then it answers only the request it quotes.
export function isAnswered(messages: Envelope[], message: Envelope) {
  return messages.slice(messages.indexOf(message) + 1).some((later) => {
    if (later.from !== HUMAN || later.to !== message.from || later.thread !== message.thread) return false;
    const quote = quoteIn(later.body);
    return quote === undefined || quotes(quote, message.body);
  });
}

// Requests to the human without an answer yet, in the order of `messages`.
export const waiting = (messages: Envelope[]) =>
  messages.filter(
    (message) => message.to === HUMAN && message.from !== HUMAN && WAITING.includes(message.intent) && !isAnswered(messages, message),
  );

// The text to send as the answer to `message`. When the agent has other requests open on the thread, it
// quotes the one it answers, so an "Approved." can't be taken for the others.
export function answerTo(message: Envelope, text: string, open: Envelope[]) {
  const others = open.filter((other) => other.id !== message.id && other.from === message.from && other.thread === message.thread);
  if (others.length === 0) return text;
  const asked = oneLine(message.body);
  const similar = others.map((other) => oneLine(other.body)).filter((other) => other !== asked);
  let length = QUOTE_LENGTH;
  while (length < asked.length && similar.some((other) => other.startsWith(asked.slice(0, length)))) length += QUOTE_LENGTH;
  // Never ends in half an emoji.
  const quote = length < asked.length ? `${asked.slice(0, length).replace(/[\uD800-\uDBFF]$/, "")}…` : asked;
  return `> ${quote}\n\n${text}`;
}
