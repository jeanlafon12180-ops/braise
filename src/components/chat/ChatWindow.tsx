import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { RESUME_TEXT, isHiddenMessage, lastVisibleUserMessage } from "@/lib/ai/message-meta";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  type PromptInputMessage,
} from "@/components/ai-elements/prompt-input";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { Shimmer } from "@/components/ai-elements/shimmer";
import logo from "@/assets/logo.png";

const SUGGESTIONS = [
  "Explique-moi la relativité simplement",
  "Écris un poème sur l'automne",
  "Aide-moi à organiser ma semaine",
  "Donne-moi une recette rapide et saine",
];

// The thinking block the reader should see: the latest one that actually has words.
function liveReasoningIndex(message: UIMessage) {
  return message.parts.reduce(
    (acc, part, i) =>
      part.type === "reasoning" && typeof part.text === "string" && part.text.trim() !== "" ? i : acc,
    -1,
  );
}

function hasAnswer(message: UIMessage) {
  return message.parts.some(
    (part) => part.type === "text" && typeof part.text === "string" && part.text.trim() !== "",
  );
}

// A reply only has something to show once it has an answer or a thinking block with words.
function hasVisibleOutput(message?: UIMessage) {
  if (!message) return false;
  return hasAnswer(message) || liveReasoningIndex(message) >= 0;
}

function thinkingMessage(isStreaming: boolean, duration?: number) {
  if (isStreaming) return <Shimmer duration={1}>Réflexion en cours…</Shimmer>;
  if (duration === undefined) return <p>Réflexion de Braise</p>;
  return <p>Braise a réfléchi {duration} s</p>;
}

export function ChatWindow({
  threadId,
  initialMessages,
  onSaved,
}: {
  threadId: string;
  initialMessages: UIMessage[];
  onSaved: (messages: UIMessage[]) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: { threadId },
        headers: async (): Promise<Record<string, string>> => {
          const { data } = await supabase.auth.getSession();
          const token = data.session?.access_token;
          return token ? { Authorization: `Bearer ${token}` } : {};
        },
      }),
    [threadId],
  );

  const stopSavedRef = useRef(false);
  const [stoppedId, setStoppedId] = useState<string | null>(null);
  const { messages, sendMessage, status, stop } = useChat({
    id: threadId,
    messages: initialMessages,
    transport,
    onError: (err) => toast.error(err.message || "Erreur réseau"),
    onFinish: async ({ message, messages: finished, isAbort }) => {
      if (isAbort && !stopSavedRef.current) {
        stopSavedRef.current = true;
        if (message?.role === "assistant") setStoppedId(message.id);
        const { data } = await supabase.auth.getUser();
        const userId = data.user?.id;
        const lastUser = lastVisibleUserMessage(finished);
        if (userId) {
          const parts = (message?.parts ?? []).map((p) => ({ ...p })) as UIMessage["parts"];
          let lastText = -1;
          parts.forEach((p, i) => p.type === "text" && (lastText = i));
          if (lastText >= 0) {
            const t = parts[lastText] as { type: "text"; text: string };
            t.text = `${t.text}\n\n_Arrêté._`;
          } else {
            parts.push({ type: "text", text: "_Arrêté._" } as never);
          }
          const now = Date.now();
          const rows = [
            ...(lastUser ? [{ m: lastUser, parts: lastUser.parts }] : []),
            ...(message?.role === "assistant" ? [{ m: message, parts }] : []),
          ].map(({ m, parts: p }, i) => ({
            created_at: new Date(now + i).toISOString(),
            thread_id: threadId,
            user_id: userId,
            sdk_id: m.id,
            role: m.role,
            parts: p as never,
          }));
          const { error } = await supabase.from("messages").upsert(rows, { onConflict: "thread_id,sdk_id" });
          if (error) console.error("Failed to save stopped reply", error);
          await supabase.from("threads").update({ updated_at: new Date().toISOString() }).eq("id", threadId);
        }
      }
      onSaved(finished);
    },
  });

  useEffect(() => {
    if (status === "submitted" || status === "streaming") stopSavedRef.current = false;
  }, [status]);

  const busy = status === "submitted" || status === "streaming";
  const last = messages[messages.length - 1];

  useEffect(() => {
    if (!busy) textareaRef.current?.focus();
  }, [busy]);

  function send(text: string) {
    if (!text.trim() || busy) return;
    sendMessage({ text });
  }

  const lastStopped =
    !busy &&
    last?.role === "assistant" &&
    (last.id === stoppedId ||
      last.parts.some((p) => p.type === "text" && p.text.trimEnd().endsWith("_Arrêté._")));

  function resume() {
    setStoppedId(null);
    sendMessage({ text: RESUME_TEXT, metadata: { hidden: true } });
  }

  const handleSubmit = (msg: PromptInputMessage) => send(msg.text ?? "");
  const waiting = busy && (last?.role === "assistant" ? !hasVisibleOutput(last) : true);

  return (
    <div className="flex h-full flex-col">
      <Conversation className="flex-1">
        <ConversationContent className="mx-auto w-full max-w-3xl px-4 py-10">
          {messages.length === 0 ? (
            <ConversationEmptyState>
              <img src={logo} alt="Braise" width={72} height={72} className="size-18" />
              <h1 className="mt-2 text-4xl font-semibold tracking-tight">Comment puis-je vous aider ?</h1>
              <p className="text-muted-foreground">Posez une question, demandez un texte, une idée, un code…</p>
              <div className="mt-6 grid w-full max-w-xl gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-xl border bg-card px-4 py-3 text-left text-sm text-card-foreground transition hover:border-primary hover:bg-accent"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </ConversationEmptyState>
          ) : (
            mergeResumed(messages.filter((m) => !isHiddenMessage(m))).map((m) => {
              // Only the latest thinking block is shown, so the reply doesn't pile up.
              const reasoningIndex = liveReasoningIndex(m);
              const answerStarted = hasAnswer(m);
              return (
                <Message key={m.key} from={m.role}>
                  <MessageContent>
                    {m.parts.map((part, i) => {
                      if (part.type === "text") {
                        return m.role === "assistant" ? (
                          <MessageResponse key={i}>{part.text}</MessageResponse>
                        ) : (
                          <p key={i} className="whitespace-pre-wrap">
                            {part.text}
                          </p>
                        );
                      }
                      if (part.type === "reasoning" && part.text && i === reasoningIndex) {
                        return (
                          <Reasoning
                            key={i}
                            isStreaming={busy && m.id === last?.id && !answerStarted && i === reasoningIndex}
                          >
                            <ReasoningTrigger getThinkingMessage={thinkingMessage} />
                            <ReasoningContent>{part.text}</ReasoningContent>
                          </Reasoning>
                        );
                      }
                      return null;
                    })}
                  </MessageContent>
                </Message>
              );
            })
          )}
          {lastStopped && (
            <div className="flex justify-start">
              <button
                type="button"
                onClick={resume}
                className="rounded-full border bg-card px-4 py-1.5 text-sm text-card-foreground transition hover:border-primary hover:bg-accent"
              >
                ▶ Reprendre la réponse
              </button>
            </div>
          )}
          {waiting && (
            <Message from="assistant">
              <MessageContent>
                <Shimmer>Réflexion en cours…</Shimmer>
              </MessageContent>
            </Message>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="mx-auto w-full max-w-3xl px-4 pb-6">
        <PromptInput onSubmit={handleSubmit} className="rounded-2xl bg-card shadow-2xl">
          <PromptInputTextarea ref={textareaRef} placeholder="Écrivez votre message…" autoFocus />
          <PromptInputFooter className="justify-end">
            <PromptInputSubmit status={status} onStop={stop} />
          </PromptInputFooter>
        </PromptInput>
        <p className="mt-2 text-center text-xs text-muted-foreground">
          Braise peut se tromper. Vérifiez les informations importantes.
        </p>
      </div>
    </div>
  );
}

const STOP_MARK = /\s*_Arrêté\._\s*$/;

// Joins a stopped reply and its continuation into a single visible block.
function mergeResumed(list: UIMessage[]) {
  const out: (UIMessage & { key: string })[] = [];
  for (const m of list) {
    const prev = out[out.length - 1];
    if (prev && prev.role === "assistant" && m.role === "assistant") {
      const parts = prev.parts.map((p) =>
        p.type === "text" ? { ...p, text: p.text.replace(STOP_MARK, "") } : p,
      );
      out[out.length - 1] = { ...m, key: prev.key, parts: [...parts, ...m.parts] };
    } else {
      out.push({ ...m, key: m.id });
    }
  }
  return out;
}
