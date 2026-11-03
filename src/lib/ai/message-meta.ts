import type { UIMessage } from "ai";

// Instruction sent to the model when the reader asks Braise to carry on a stopped reply.
export const RESUME_TEXT =
  "Continue ta réponse exactement là où tu t'es arrêté, sans répéter ce qui a déjà été écrit.";

export type MessageMeta = { hidden?: boolean };

// A hidden message steers the model but must never show up as one of the reader's messages.
export function isHiddenMessage(message: UIMessage) {
  return (message.metadata as MessageMeta | undefined)?.hidden === true;
}

// The last message the reader actually wrote, ignoring resume instructions.
export function lastVisibleUserMessage(messages: UIMessage[]) {
  return [...messages].reverse().find((m) => m.role === "user" && !isHiddenMessage(m));
}
