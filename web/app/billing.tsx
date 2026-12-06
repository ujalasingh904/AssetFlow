"use client";

import { LoaderCircle } from "lucide-react";

import { useEffect, useState } from "react";
import type { User } from "@firebase/auth";
import { WritingField } from "./ai-assist";
import { api, errorText, type Profile } from "./lib";

type Props = { user: User; profile: Profile };
type Payment = { id: number; amount_rupees: number; state: string };
type Bill = {
  days: number; gross: number; paid: number; waived: number; due: number; mine: boolean;
  enabled: boolean; payments: Payment[];
  waiver: { amount_rupees: number; reason: string; state: string } | null;
};
type Notice = { unread: boolean; id: number; asset: string; borrower: string; kind: string; at: string; source: number };
const money = (n: number) => "₹" + n.toLocaleString("en-IN");

export function FinePanel({ user, profile, loanId }: Props & { loanId: number }) {
  const path = "/billing/loans/" + loanId;
  const [bill, setBill] = useState<Bill>();
  const [reason, setReason] = useState("");
  const [url, setUrl] = useState("");
  const [issue, setIssue] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<Bill>(user, path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setBill(data); setIssue(""); }
    }).catch(e => { if (!controller.signal.aborted) setIssue(errorText(e)); });
    return () => controller.abort();
  }, [user, path, revision]);

  async function act(endpoint: string, body?: object) {
    setBusy(true); setIssue(""); setMessage(""); setUrl("");
    try {
      const result = await api<{state?: string; url?: string}>(user, path + endpoint, {
        method: "POST", body: body ? JSON.stringify(body) : undefined,
      });
      setBill(await api<Bill>(user, path));
      setUrl(result.url || "");
      setMessage(result.state === "pending" && !result.url ? "Payment is still pending." : "Balance updated.");
    } catch (e) { setIssue(errorText(e)); }
    finally { setBusy(false); }
  }

  const open = bill?.payments.find(p => p.state === "pending");
  return <section className="sub-panel stack">
    <div className="section-title"><h3>Late return fine</h3>
      <button type="button" className="text-button" onClick={() => setRevision(n => n+1)}>Refresh</button></div>
    {issue && <p role="alert" className="notice error">{issue}</p>}
    {message && <p role="status">{message}</p>}
    {busy && <small className="inline-loading" role="status"><LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> Updating balance…</small>}
    {!bill && !issue && <small className="inline-loading" role="status"><LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> Loading balance…</small>}
    {bill && <>
      <p>{bill.days} late days × ₹100 = {money(bill.gross)} · Paid {money(bill.paid)} · Waived {money(bill.waived)}</p>
      <strong>Outstanding {money(bill.due)}</strong>
      {bill.waiver && <p>Waiver {bill.waiver.state} · {money(bill.waiver.amount_rupees)}<br/>{bill.waiver.reason}</p>}
      {bill.mine && bill.due > 0 && bill.waiver?.state !== "pending" && <>
        <small>Razorpay Test Mode · No real money is charged.</small>
        {!bill.enabled ? <p>Checkout is unavailable. Contact the workspace admin.</p> :
          url && open ? <a className="primary" href={url} target="_blank" rel="noopener noreferrer">
            Open Razorpay checkout · {money(open.amount_rupees)}</a> :
          <button type="button" className="primary" disabled={busy} onClick={() => void act("/checkout")}>
            {open ? "Resume checkout" : "Pay " + money(bill.due) + " with Razorpay"}</button>}
        {open && <div className="inline-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => void act("/payments/check")}>Check payment</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => void act("/payments/cancel")}>Cancel checkout</button>
        </div>}
        {!bill.waiver && !open && <form className="stack" onSubmit={e => { e.preventDefault(); void act("/waiver", { reason: reason.trim() }); }}>
          <WritingField user={user} enabled={profile.ai_enabled} task="waiver" label="Reason for waiver" required minLength={5} maxLength={1000} value={reason} onEdit={setReason} />
          <small>One request per loan. Further late days accrue until staff record the return.</small>
          <button className="secondary" disabled={busy || reason.trim().length < 5}>Request waiver of {money(bill.due)}</button>
        </form>}
      </>}
      {profile.role === "admin" && bill.waiver?.state === "pending" && <div className="inline-actions">
        {(["approved", "rejected"] as const).map(decision => <button key={decision} type="button" className="secondary"
          disabled={busy} onClick={() => void act("/waiver/review", { decision })}>
          {decision === "approved" ? "Approve waiver" : "Reject waiver"}</button>)}</div>}
      {!!bill.payments.length && <details><summary>Test payment history</summary>
        {bill.payments.map(p => <p key={p.id}>Payment #{p.id} · {money(p.amount_rupees)} · {p.state}</p>)}</details>}
    </>}
  </section>;
}

export function NotificationCenter({ user, onOpenLoan }: { user: User; onOpenLoan: (id: number) => Promise<void> }) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{items: Notice[]; more: boolean}>();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const data = await api<{items: Notice[]; more: boolean}>(user, "/billing/notifications?offset=" + offset, {signal: controller.signal});
        if (!controller.signal.aborted) { setPage(data); setError(""); }
      } catch (e) { if (!controller.signal.aborted) setError(errorText(e)); }
    }
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [user, offset, revision]);
  function navigate(n: number) { setPage(undefined); setOffset(n); }
  async function openNotice(notice: Notice) {
    setOpening(true);
    try {
      await onOpenLoan(notice.id);
      if (notice.unread) {
        await api(user, "/billing/notifications/open", {
          method: "POST", body: JSON.stringify({ kind: notice.kind, source: notice.source }),
        });
        setPage(current => current && ({ ...current, items: current.items.map(item =>
          item.kind === notice.kind && item.source === notice.source ? { ...item, unread: false } : item
        ) }));
        setRevision(value => value + 1);
      }
    } catch (e) { setError(errorText(e)); }
    finally { setOpening(false); }
  }
  return <section className="group stack" aria-label="Notifications">
    <div className="section-title"><h2>Inbox</h2>
      <button className="text-button" onClick={() => setRevision(n => n+1)}>Refresh</button></div>
      {error && <p role="alert" className="notice error">{error}</p>}
      {!page && !error && <p className="inline-loading" role="status"><LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> Loading notifications…</p>}
      {page?.items.length === 0 && <p>No notifications yet.</p>}
      <ul className="activity-list">{page?.items.map(n => <li key={n.kind + n.source} className={n.unread ? "notification-unread" : undefined}><div>
        {n.unread && <span className="notification-label">New notification</span>}
        <strong>{n.kind} · {n.asset}</strong><small>Loan #{n.id} · {n.borrower} · {new Date(n.at).toLocaleString()}</small>
        <button className="text-button" disabled={opening} onClick={() => void openNotice(n)}>Open notification</button>
      </div></li>)}</ul>
      {(offset > 0 || page?.more) && <div className="inline-actions">
        <button className="secondary" disabled={!offset} onClick={() => navigate(Math.max(0, offset-30))}>Previous</button>
        <button className="secondary" disabled={!page?.more} onClick={() => navigate(offset+30)}>Next</button></div>}
  </section>;
}
