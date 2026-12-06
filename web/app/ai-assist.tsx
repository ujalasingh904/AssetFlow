"use client";

import type { User } from "@firebase/auth";
import { LoaderCircle, ArrowRight, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type TextareaHTMLAttributes } from "react";
import { api, errorText } from "./lib";

type Task = "purpose" | "description" | "maintenance" | "repair" | "decision" | "return" | "cancel" | "waiver";

type AssistProps = {
  user: User;
  path: string;
  label: string;
  disclosure: string;
  body?: { task: Task; notes: string };
  onApply?: (value: string) => void;
};

export function AiAssist({ user, path, label, disclosure, body, onApply }: AssistProps) {
  const [draft, setDraft] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function generate() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setIssue("");
    try {
      const result = await api<{ text: string }>(user, path, {
        method: "POST", signal: controller.signal, body: body && JSON.stringify(body),
      });
      if (!controller.signal.aborted) setDraft(result.text);
    } catch (error) {
      if (!controller.signal.aborted) setIssue(errorText(error));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="ai-assist">
    <button type="button" className="text-button" disabled={busy || (body && body.notes.trim().length < 3)}
      onClick={() => void generate()}>{busy ? <LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> : <Sparkles size={15} />} {busy ? "Generating…" : label}</button>
    <small>{disclosure}</small>
    {issue && <small role="alert">{issue}</small>}
    {draft && <div className="sub-panel stack" role="status">
      <p className="ai-result">{draft}</p>
      <div className="inline-actions">{onApply && <button type="button" className="secondary"
        onClick={() => { onApply(draft); setDraft(""); }}>Use draft</button>}
        <button type="button" className="text-button" onClick={() => setDraft("")}>Dismiss</button></div>
    </div>}
  </div>;
}

type FieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value" | "defaultValue"> & {
  label: string; task: Task; user: User; enabled: boolean; initial?: string;
  value?: string; onEdit?: (value: string) => void;
};

export function WritingField({ label, task, user, enabled, initial = "", value, onEdit, ...attrs }: FieldProps) {
  const [local, setLocal] = useState(initial);
  const notes = value ?? local;
  const edit = onEdit ?? setLocal;
  return <div>
    <label>{label}<textarea {...attrs} value={notes} onChange={event => edit(event.target.value)} /></label>
    {enabled && <AiAssist key={JSON.stringify([task, notes])} user={user} path="/ai/writing"
      body={{ task, notes }} label="Polish with AI" onApply={edit}
      disclosure="Enter rough notes first. Generating sends this field to the AI assistant. Omit personal details." />}
  </div>;
}

type ChatAsset = {
  id: number; tag: string; name: string; category: string; location: string;
  status: string; photo_url: string | null; reason: string;
};
type ChatMessage = { role: "user" | "assistant"; content: string; items?: ChatAsset[] };

export function EquipmentChat({ user, open, enabled }: {
  user: User; open: (id: number) => void; enabled: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);

  useEffect(() => {
    transcript.current?.scrollTo({ top: transcript.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  async function send(text = message) {
    const prompt = text.trim();
    if (!prompt || busy || !enabled) return;
    setMessage("");
    setIssue("");
    setBusy(true);
    const history = messages.slice(-8).map(({ role, content, items }) => ({
      role,
      content: items?.length
        ? content + " Suggested items: " + items.map(item => item.name + " (" + item.reason + ")").join("; ")
        : content,
    }));
    setMessages(current => [...current, { role: "user", content: prompt }]);
    try {
      const result = await api<{reply: string; items: ChatAsset[]}>(user, "/ai/equipment-matches", {
        method: "POST",
        body: JSON.stringify({ message: prompt, history }),
      });
      setMessages(current => [...current, { role: "assistant", content: result.reply, items: result.items }]);
    } catch (error) {
      setIssue(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="equipment-chat">
    <header className="equipment-chat-header">
      <span className="equipment-chat-mark"><Sparkles size={19} /></span>
      <div><h2>AssetFlow AI</h2><p>Equipment guide · Catalog aware</p></div>
      {messages.length > 0 && <button className="text-button" type="button" onClick={() => {
        if (!busy) { setMessages([]); setIssue(""); }
      }}>New chat</button>}
    </header>
    {!enabled ? <div className="chat-disabled"><p>AI chat is unavailable right now. Browse the equipment catalog to find an item.</p></div> :
      <>
        <div className="equipment-chat-transcript" ref={transcript} role="log" aria-live="polite">
          {messages.length === 0 && <div className="chat-welcome">
            <span className="chat-welcome-icon"><Sparkles size={21} /></span>
            <h3>What are you looking to borrow?</h3>
            <p>Tell me what you’re working on. I can suggest equipment from this workspace and show you the details.</p>
            <div className="chat-prompts">
              {["I need to record an interview", "What can I use for a presentation?", "Help me find a laptop for design work"].map(prompt =>
                <button key={prompt} type="button" className="chat-prompt" disabled={busy} onClick={() => void send(prompt)}>{prompt}</button>)}
            </div>
          </div>}
          {messages.map((entry, index) => <article key={index} className={`chat-message ${entry.role}`}>
            <div className="chat-bubble">{entry.content}</div>
            {entry.items?.map(asset => <button key={asset.id} type="button" className="chat-asset-card" onClick={() => open(asset.id)}>
              {asset.photo_url ? <img src={asset.photo_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                : <span className="chat-asset-placeholder"><Sparkles size={18} /></span>}
              <span className="chat-asset-copy">
                <small>{asset.tag} · {asset.category}</small>
                <strong>{asset.name}</strong>
                <span>{asset.reason}</span>
                <span className="chat-asset-link">View equipment details <ArrowRight size={14} /></span>
              </span>
            </button>)}
          </article>)}
          {busy && <div className="inline-loading" role="status"><LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> Finding useful matches…</div>}
          {issue && <div className="notice error" role="alert">{issue}</div>}
        </div>
        <form className="equipment-chat-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
          <textarea value={message} maxLength={500} rows={2} disabled={busy}
            aria-label="Message the equipment assistant" placeholder="Describe what you need…"
            onChange={event => setMessage(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); }
            }} />
          <div><small>AI can make mistakes. Confirm availability in the equipment details.</small>
            <button type="submit" className="primary" disabled={busy || message.trim().length < 3}>
              <ArrowRight size={16} /> Send</button></div>
        </form>
      </>}
  </section>;
}
