"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageSquare, Send, Sparkles, X } from "lucide-react";
import type { ChatMessage } from "@/lib/types";

const ADMIN_PROMPT_CHIPS = [
  "Why did we receive this score?",
  "Where are our competitors stronger?",
  "What are our strongest signals?",
  "What changed since the previous audit?",
  "Show the sales opportunity score",
  "Which buying signals are recent?",
  "Show the email draft",
];

const CLIENT_PROMPT_CHIPS = [
  "What are our top growth barriers?",
  "Where are our competitors stronger?",
  "What is working well today?",
  "How can Marvoz help first?",
];

export function AnalystDrawer({
  admin,
  open,
  onClose,
  reportId,
  companyName,
}: {
  admin: boolean;
  open: boolean;
  onClose: () => void;
  reportId: string;
  companyName: string;
}) {
  const [mode, setMode] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content: admin
        ? `Ask about ${companyName}’s score, strengths, competitor benchmarks or changes since the last scan. References like [E1] open the supporting evidence.`
        : `Ask about ${companyName}’s growth barriers, buyer experience, competitor snapshot, or how Marvoz can help.`,
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 80);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  function reveal(id: string) {
    onClose();
    const detail = document.getElementById(id);
    if (!(detail instanceof HTMLDetailsElement)) return;
    detail.open = true;
    const group = detail.parentElement?.closest("details");
    if (group) group.open = true;
    detail.scrollIntoView({ block: "center" });
  }
  async function ask(question: string) {
    const trimmed = question.trim();
    if (!trimmed || loading) return;

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          question: trimmed,
          history: messages
            .slice(-6)
            .map((m) => ({ ...m, content: m.content.slice(0, 1800) })),
        }),
      });
      const data = (await res.json()) as {
        answer?: string;
        error?: string;
        mode?: string;
      };
      if (data.mode)
        setMode(data.mode === "gemini" ? "Gemini" : "Local analysis");
      setMessages([
        ...nextMessages,
        {
          role: "assistant",
          content:
            data.answer ||
            data.error ||
            "Could not generate an answer right now.",
        },
      ]);
    } catch {
      setMessages([
        ...nextMessages,
        {
          role: "assistant",
          content: "Network error while contacting the analyst endpoint.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Ask the Analyst"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#143D32] text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Ask the Analyst
              </h2>
              <p className="text-xs text-slate-500">
                {companyName} · {mode || "Report analysis"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close analyst drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.map((msg, i) => (
            <div
              key={i}
              className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-800"
                }`}
              >
                {admin && msg.role === "assistant"
                  ? msg.content.split(/(\[E\d+\])/g).map((part, n) =>
                      /^\[E\d+\]$/.test(part) ? (
                        <button
                          className="font-bold underline"
                          key={n}
                          onClick={() => reveal(part.slice(1, -1))}
                        >
                          {part}
                        </button>
                      ) : (
                        part
                      ),
                    )
                  : msg.content}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reviewing the
              report...
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="border-t border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(admin ? ADMIN_PROMPT_CHIPS : CLIENT_PROMPT_CHIPS).map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => ask(chip)}
                disabled={loading}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
              >
                <MessageSquare className="h-3 w-3" />
                {chip}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="flex gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about this report…"
              maxLength={1500}
              aria-label="Question about this report"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex items-center justify-center rounded-lg bg-[#143D32] px-3.5 py-2 text-white hover:bg-[#0F2E26] disabled:opacity-50"
              aria-label="Send question"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
