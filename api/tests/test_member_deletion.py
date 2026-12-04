from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException

import app as api


@pytest.mark.parametrize("actor,target,record", [
    ({"uid": "staff", "role": "staff"}, "borrower", None),
    ({"uid": "borrower", "role": "borrower"}, "staff", None),
    ({"uid": "admin", "role": "admin"}, "admin", None),
    ({"uid": "admin", "role": "admin"}, "other", {"role": "admin", "deleted_at": None}),
])
def test_protected_accounts(monkeypatch, actor, target, record):
    remove = Mock()
    monkeypatch.setattr(api, "engine", lambda: SimpleNamespace(begin=nullcontext))
    monkeypatch.setattr(api, "one", lambda *a, **kw: record)
    monkeypatch.setattr(api, "delete_firebase_user", remove)
    with pytest.raises(HTTPException) as error:
        api.delete_member(target, actor)
    assert error.value.status_code == 403
    remove.assert_not_called()


@pytest.mark.parametrize("role", ["staff", "borrower"])
def test_delete_and_retry(monkeypatch, role):
    actor = {"uid": "owner", "role": "admin"}
    record = {"role": role, "deleted_at": None}
    remove, audit = Mock(), Mock()
    monkeypatch.setattr(api, "engine", lambda: SimpleNamespace(begin=nullcontext))
    monkeypatch.setattr(api, "one", lambda *a, **kw: record)
    monkeypatch.setattr(api, "query", lambda *a, **kw: record.update(deleted_at="now"))
    monkeypatch.setattr(api, "delete_firebase_user", remove)
    monkeypatch.setattr(api, "event", audit)
    for _ in range(2):
        assert api.delete_member("target", actor) == {"ok": True}
    remove.assert_called_once_with("target")
    audit.assert_called_once()
