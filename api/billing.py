import json
import os
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import Field
from starlette.concurrency import run_in_threadpool

import razorpay_gateway as gateway
from db import engine, one, query, rows
from identity import require_role
from inventory import User
from settings import Input, today

router = APIRouter(prefix="/billing", tags=["Loan billing"])
DAILY_RATE = 100


class WaiverRequest(Input):
    reason: str = Field(min_length=5, max_length=1000)


class Review(Input):
    decision: Literal["approved", "rejected"]


def zone():
    return os.getenv("BUSINESS_TIMEZONE", "Asia/Kolkata")


def get_loan(db, loan_id, user, *, owner=False, lock=False):
    sql = "SELECT * FROM loans WHERE id=:id" + (" FOR UPDATE" if lock else "")
    loan = one(db, sql, id=loan_id)
    if not loan or ((owner or user["role"] == "borrower") and loan["borrower_uid"] != user["uid"]):
        raise HTTPException(404, "Loan not found.")
    return loan


def balance(db, loan):
    days = 0
    if loan["status"] == "checked_out":
        days = max(0, (today() - loan["ends"]).days)
    elif loan["status"] == "returned" and loan["returned_at"]:
        returned = loan["returned_at"].astimezone(ZoneInfo(zone())).date()
        days = max(0, (returned - loan["ends"]).days)
    payments = rows(db, """
        SELECT id, amount_rupees, state, completed_at FROM fine_payments
        WHERE loan_id=:id ORDER BY id DESC
    """, id=loan["id"])
    waiver = one(db, "SELECT amount_rupees, reason, state FROM fine_waivers WHERE loan_id=:id", id=loan["id"])
    gross = days * DAILY_RATE
    paid = sum(p["amount_rupees"] for p in payments if p["state"] == "paid")
    waived = waiver["amount_rupees"] if waiver and waiver["state"] == "approved" else 0
    return dict(days=days, gross=gross, paid=paid, waived=waived, due=max(0, gross-paid-waived),
                payments=payments, waiver=waiver)


def pending(db, loan_id):
    return one(db, "SELECT * FROM fine_payments WHERE loan_id=:id AND state='pending'", id=loan_id)


def reconcile(db, payment, link):
    amount = payment["amount_rupees"] * 100
    if link.get("id") != payment["link_id"] or link.get("currency") != "INR" or link.get("amount") != amount:
        raise HTTPException(502, "Payment details do not match the recorded loan fine.")
    state = link.get("status")
    if state == "paid" and link.get("amount_paid") != amount:
        raise HTTPException(502, "Full payment has not been confirmed.")
    if state not in {"paid", "cancelled", "expired"}:
        return "pending"
    query(db, "UPDATE fine_payments SET state=:state, completed_at=now() WHERE id=:id AND state='pending'",
          state=state, id=payment["id"])
    return state


@router.get("/loans/{loan_id}")
def bill(loan_id: int, user: User):
    with engine().connect() as db:
        loan = get_loan(db, loan_id, user)
        return {**balance(db, loan), "mine": loan["borrower_uid"] == user["uid"], "enabled": gateway.enabled()}


@router.post("/loans/{loan_id}/checkout")
def checkout(loan_id: int, user: User):
    with engine().begin() as db:
        loan = get_loan(db, loan_id, user, owner=True, lock=True)
        payment = pending(db, loan_id)
        if payment:
            link = gateway.call("GET", "/" + payment["link_id"])
            state = reconcile(db, payment, link)
            if state != "pending":
                return {"state": state}
        else:
            bill = balance(db, loan)
            if bill["waiver"] and bill["waiver"]["state"] == "pending":
                raise HTTPException(409, "Waiver awaiting admin review.")
            if not bill["due"]:
                raise HTTPException(409, "No outstanding fine.")
            link = gateway.create(loan_id, bill["due"])
            if not str(link.get("id", "")).startswith("plink_"):
                raise HTTPException(502, "Invalid payment link.")
            query(db, "INSERT INTO fine_payments (loan_id,amount_rupees,link_id) VALUES (:id,:amount,:link)",
                  id=loan_id, amount=bill["due"], link=link["id"])
        url = link.get("short_url", "")
        if not url.startswith("https://"):
            raise HTTPException(502, "Checkout URL unavailable.")
        return {"state": "pending", "url": url}


@router.post("/loans/{loan_id}/payments/{action}")
def update_payment(loan_id: int, action: Literal["check", "cancel"], user: User):
    with engine().begin() as db:
        get_loan(db, loan_id, user, owner=True, lock=True)
        payment = pending(db, loan_id)
        if not payment:
            return {"state": "none"}
        path = "/" + payment["link_id"]
        state = reconcile(db, payment, gateway.call("GET", path))
        if action == "cancel" and state == "pending":
            try:
                link = gateway.call("POST", path + "/cancel")
            except HTTPException:
                link = gateway.call("GET", path)
                if link.get("status") not in {"paid", "cancelled", "expired"}:
                    raise
            state = reconcile(db, payment, link)
        return {"state": state}


def settle(link_id):
    with engine().begin() as db:
        target = one(db, "SELECT loan_id FROM fine_payments WHERE link_id=:link", link=link_id)
        if target:
            one(db, "SELECT id FROM loans WHERE id=:id FOR UPDATE", id=target["loan_id"])
            payment = pending(db, target["loan_id"])
            if payment and payment["link_id"] == link_id:
                reconcile(db, payment, gateway.call("GET", "/" + link_id))


@router.post("/razorpay/webhook")
async def webhook(request: Request):
    body = await request.body()
    if not gateway.valid_signature(body, request.headers.get("X-Razorpay-Signature")):
        raise HTTPException(400, "Invalid webhook signature.")
    try:
        event = json.loads(body)
        if event["event"] == "payment_link.paid":
            link_id = event["payload"]["payment_link"]["entity"]["id"]
            if not isinstance(link_id, str):
                raise ValueError()
            await run_in_threadpool(settle, link_id)
    except (ValueError, KeyError, TypeError):
        raise HTTPException(400, "Invalid webhook payload.") from None
    return {"ok": True}


@router.post("/loans/{loan_id}/waiver", status_code=201)
def request_waiver(loan_id: int, data: WaiverRequest, user: User):
    with engine().begin() as db:
        bill = balance(db, get_loan(db, loan_id, user, owner=True, lock=True))
        if bill["waiver"] or not bill["due"]:
            raise HTTPException(409, "A waiver already exists or no fine is due.")
        if pending(db, loan_id):
            raise HTTPException(409, "Check or cancel the open payment first.")
        query(db, "INSERT INTO fine_waivers (loan_id,amount_rupees,reason) VALUES (:id,:amount,:reason)",
              id=loan_id, amount=bill["due"], reason=data.reason)
    return {"ok": True}


@router.post("/loans/{loan_id}/waiver/review")
def review(loan_id: int, data: Review, user: User):
    require_role(user, "admin")
    with engine().begin() as db:
        get_loan(db, loan_id, user, lock=True)
        updated = one(db, """
            UPDATE fine_waivers SET state=:state, reviewed_at=now(), reviewed_by=:uid
            WHERE loan_id=:id AND state='pending' RETURNING loan_id
        """, state=data.decision, uid=user["uid"], id=loan_id)
        if not updated:
            raise HTTPException(409, "No pending waiver for this loan.")
    return {"ok": True}


NOTICE_QUERY = """
WITH visible AS (
                SELECT l.*, a.name AS asset, m.name AS borrower FROM loans l
                JOIN assets a ON a.id=l.asset_id JOIN members m ON m.uid=l.borrower_uid
                WHERE :staff OR l.borrower_uid=:uid
            ), notices AS (
                SELECT l.id, l.asset, l.borrower, 'Reservation approved' AS kind,
                       e.created_at AS at, e.id AS source
                FROM visible l JOIN events e ON e.loan_id=l.id
                WHERE e.action='approve' AND l.borrower_uid=:uid
                UNION ALL
                SELECT l.id,l.asset,l.borrower,'Equipment requested',e.created_at,e.id
                FROM visible l JOIN events e ON e.loan_id=l.id
                WHERE :staff AND e.action='request_submitted'
                UNION ALL
                SELECT l.id,l.asset,l.borrower,'Loan became overdue',
                       ((l.ends+1)::timestamp AT TIME ZONE :zone),l.id FROM visible l
                WHERE (l.status='checked_out' AND l.ends<:today)
                   OR (l.status='returned' AND (l.returned_at AT TIME ZONE :zone)::date > l.ends)
                UNION ALL
                SELECT l.id,l.asset,l.borrower,'Waiver requested',w.requested_at,l.id
                FROM visible l JOIN fine_waivers w ON w.loan_id=l.id WHERE :staff
                UNION ALL
                SELECT l.id,l.asset,l.borrower,'Waiver ' || w.state,w.reviewed_at,l.id
                FROM visible l JOIN fine_waivers w ON w.loan_id=l.id
                WHERE w.state<>'pending' AND l.borrower_uid=:uid
                UNION ALL
                SELECT l.id,l.asset,l.borrower,'Razorpay test payment received',p.completed_at,p.id
                FROM visible l JOIN fine_payments p ON p.loan_id=l.id WHERE p.state='paid'
            )
"""


def notice_params(user):
    return dict(staff=user["role"] in {"admin", "staff"}, uid=user["uid"], today=today(), zone=zone())


@router.get("/notifications")
def notifications(user: User, offset: int = Query(0, ge=0)):
    with engine().connect() as db:
        items = rows(db, NOTICE_QUERY + """
            SELECT n.*, r.uid IS NULL AS unread
            FROM notices n LEFT JOIN notification_reads r
              ON r.uid=:uid AND r.kind=n.kind AND r.source=n.source
            WHERE r.opened_at IS NULL OR r.opened_at > now() - interval '24 hours'
            ORDER BY n.at DESC, n.kind, n.source DESC LIMIT 31 OFFSET :offset
        """, offset=offset, **notice_params(user))
    return {"items": items[:30], "more": len(items) > 30}


class OpenNotice(Input):
    kind: str = Field(min_length=1, max_length=64)
    source: int = Field(gt=0)


@router.post("/notifications/open")
def open_notice(data: OpenNotice, user: User):
    with engine().begin() as db:
        notice = one(db, NOTICE_QUERY + """
            SELECT id FROM notices WHERE kind=:kind AND source=:source
        """, **data.model_dump(), **notice_params(user))
        if not notice:
            raise HTTPException(404, "Notification not found.")
        query(db, """
            INSERT INTO notification_reads (uid, kind, source)
            VALUES (:uid, :kind, :source) ON CONFLICT DO NOTHING
        """, uid=user["uid"], **data.model_dump())
    return {"ok": True}
