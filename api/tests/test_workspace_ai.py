from contextlib import nullcontext
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import assistant as ai


def test_borrower_cannot_generate_staff_decision():
    with pytest.raises(HTTPException) as error:
        ai.writing(ai.WritingInput(task="decision", notes="Decline the request"), {"role": "borrower"})
    assert error.value.status_code == 403


def test_writing_respects_form_length(monkeypatch):
    monkeypatch.setattr(ai, "generate", lambda *args: ai.Suggestion(text="a" * 501))
    with pytest.raises(HTTPException) as error:
        ai.writing(ai.WritingInput(task="purpose", notes="Photography class"), {"role": "borrower"})
    assert error.value.status_code == 502


def test_finder_discards_unknown_and_repeated_ids(monkeypatch):
    monkeypatch.setattr(ai, "engine", lambda: SimpleNamespace(connect=nullcontext))
    monkeypatch.setattr(ai, "rows", lambda *args, **kwargs: [{"id": 4, "name": "Camera"}])
    monkeypatch.setattr(ai, "generate", lambda *args: ai.Matches(items=[
        ai.Match(id=n, reason="Suitable for filming.") for n in [99, 4, 4]
    ]))
    result = ai.equipment_matches(ai.FinderInput(need="Film a scene", ids=[4]), {"role": "borrower"})
    assert [match.id for match in result.items] == [4]
