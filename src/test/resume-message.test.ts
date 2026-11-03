import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { RESUME_TEXT, isHiddenMessage, lastVisibleUserMessage } from "@/lib/ai/message-meta";

function user(id: string, text: string, metadata?: unknown): UIMessage {
  return { id, role: "user", parts: [{ type: "text", text }], metadata } as UIMessage;
}

function assistant(id: string, text: string): UIMessage {
  return { id, role: "assistant", parts: [{ type: "text", text }] } as UIMessage;
}

describe("reprendre une réponse arrêtée", () => {
  it("masque la demande de reprise dans la discussion", () => {
    expect(isHiddenMessage(user("m2", RESUME_TEXT, { hidden: true }))).toBe(true);
    expect(isHiddenMessage(user("m1", "bonjour"))).toBe(false);
    expect(isHiddenMessage(assistant("a1", "Salut"))).toBe(false);
  });

  it("n'enregistre pas la demande de reprise comme message de l'utilisateur", () => {
    const messages = [
      user("m1", "bonjour"),
      assistant("a1", "Salut…"),
      user("m2", RESUME_TEXT, { hidden: true }),
      assistant("a2", "…la suite"),
    ];
    expect(lastVisibleUserMessage(messages)?.id).toBe("m1");
  });

  it("garde la demande de reprise pour le modèle", () => {
    const messages = [user("m1", "bonjour"), user("m2", RESUME_TEXT, { hidden: true })];
    expect(lastVisibleUserMessage(messages)?.id).toBe("m1");
    expect(messages[messages.length - 1].parts[0]).toEqual({ type: "text", text: RESUME_TEXT });
  });
});
