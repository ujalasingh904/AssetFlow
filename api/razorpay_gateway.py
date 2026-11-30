import hashlib
import hmac
import os
import time
from uuid import uuid4

import httpx
from fastapi import HTTPException


def enabled():
    return os.getenv("RAZORPAY_KEY_ID", "").startswith("rzp_test_") and bool(os.getenv("RAZORPAY_KEY_SECRET"))


def call(method, path, **kwargs):
    if not enabled():
        raise HTTPException(503, "Configure Razorpay test credentials on the API.")
    try:
        response = httpx.request(method, "https://api.razorpay.com/v1/payment_links" + path,
                                 auth=(os.environ["RAZORPAY_KEY_ID"], os.environ["RAZORPAY_KEY_SECRET"]),
                                 timeout=8, **kwargs)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError()
        return data
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Razorpay could not complete the request. Check status and retry.") from None


def create(loan_id, amount):
    return call("POST", "", json={
        "amount": amount * 100, "currency": "INR", "accept_partial": False,
        "reference_id": uuid4().hex, "expire_by": int(time.time()) + 3600,
        "description": f"AssetFlow fine for loan #{loan_id}",
        "notify": {"sms": False, "email": False}, "reminder_enable": False,
    })


def valid_signature(body, signature):
    secret = os.getenv("RAZORPAY_WEBHOOK_SECRET")
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.encode())
