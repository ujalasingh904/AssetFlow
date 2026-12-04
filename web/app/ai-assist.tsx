"use client";

import type { User } from "@firebase/auth";
import { Sparkles } from "lucide-react";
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
      onClick={() => void generate()}><Sparkles size={15} /> {busy ? "Generating…" : label}</button>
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

type Candidate = { id: number; name: string };

export function EquipmentFinder({ user, assets, open }: {
  user: User; assets: Candidate[]; open: (id: number) => void;
}) {
  const [need, setNeed] = useState("");
  const [items, setItems] = useState<{id: number; reason: string}[]>();
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  return <div className="equipment-finder">
    <form className="equipment-finder-form" onSubmit={async event => {
      event.preventDefault(); setBusy(true); setIssue(""); setItems(undefined);
      try {
        const result = await api<{ items: { id: number; reason: string }[] }>(user, "/ai/equipment-matches", {
          method: "POST", body: JSON.stringify({ need, ids: assets.map(a => a.id) }),
        });
        setItems(result.items);
      } catch (error) { setIssue(errorText(error)); }
      finally { setBusy(false); }
    }}>
      <div className="equipment-finder-heading"><span><Sparkles size={16} /></span><strong>AI equipment finder</strong></div>
      <small>Describe your task and get relevant catalog matches.</small>
      <div className="equipment-finder-entry">
        <label><span className="sr-only">What equipment do you need?</span><input value={need} required maxLength={300} disabled={busy}
          placeholder="e.g. Record a two-person interview"
          onChange={e => { setNeed(e.target.value); setItems(undefined); setIssue(""); }} /></label>
        <button className="primary" disabled={busy || need.trim().length < 3} aria-label="Find matching equipment">
          {busy ? "Searching…" : <><Sparkles size={15} /> Find</>}</button>
      </div>
      {issue && <small role="alert">{issue}</small>}
      {items && <div className="stack" role="status">
        {items.length === 0 && <p>No matching equipment on this page.</p>}
        {items.map(item => <div key={item.id}><button type="button" className="text-button"
          onClick={() => open(item.id)}>{assets.find(a => a.id === item.id)?.name}</button><p>{item.reason}</p></div>)}
      </div>}
    </form>
  </div>;
}
