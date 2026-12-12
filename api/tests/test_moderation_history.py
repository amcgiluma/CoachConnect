import asyncio

import pytest
from fastapi import BackgroundTasks, HTTPException

from app import main
from app.schemas import AdminSanctionCreateRequest, AuthUser


class ModerationStore:
    def __init__(self):
        self.reports = [
            {"id": f"case-{i}", "reporter_id": "sender", "reported_user_id": "target",
             "status": "open" if i == 0 else "resolved", "archived_at": None if i == 0 else "2026-01-01"}
            for i in range(104)
        ]
        self.audit = []
        self.actions = []

    async def select(self, table, **filters):
        if table == "admin_permissions":
            return [{"user_id": "admin"}] if filters["user_id"] == "eq.admin" else []
        if table == "reports":
            if "id" in filters:
                return [item for item in self.reports if filters["id"] == f"eq.{item['id']}"]
            start = int(filters["offset"])
            return self.reports[start:start + int(filters["limit"])]
        if table == "profiles":
            return [{"id": "target", "display_name": "Ana"}]
        if table == "moderation_sanctions":
            if "report_id" in filters:
                assert len(filters["report_id"].split(",")) <= 80
                return [item for item in self.actions if item["report_id"] in filters["report_id"][4:-1].split(",")]
            return self.actions
        raise AssertionError(table)

    async def insert(self, table, data):
        if table == "audit_logs":
            self.audit.append(data)
        else:
            assert table == "moderation_sanctions"
            self.actions.append({"id": "measure", **data})
            return self.actions[-1]

    async def update(self, table, data, **filters):
        assert table == "reports" and filters["id"] == "eq.case-0"
        self.reports[0].update(data)


def test_admin_history_includes_archived_cases_beyond_the_first_page(monkeypatch):
    store = ModerationStore()
    store.actions.append({"id": "old-action", "report_id": "case-103", "revoked_at": "2026-01-02"})
    monkeypatch.setattr(main, "db", store)
    with pytest.raises(HTTPException) as denied:
        asyncio.run(main.admin_reports(AuthUser(id="sender")))
    assert denied.value.status_code == 403
    rows = asyncio.run(main.admin_reports(AuthUser(id="admin")))
    assert len(rows) == 104
    assert rows[-1]["archived_at"]
    assert rows[-1]["sanctions"] == store.actions
    assert not rows[0]["sanctions"]


def test_sanction_is_confirmed_before_processing_the_communication_queue(monkeypatch):
    store = ModerationStore()
    calls = []

    async def publish(*args, **kwargs):
        calls.append("published")

    async def process():
        calls.append("processed")

    async def recognition(*args):
        calls.append("recognition")

    monkeypatch.setattr(main, "db", store)
    monkeypatch.setattr(main, "publish_event", publish)
    monkeypatch.setattr(main, "process_communication_queue", process)
    monkeypatch.setattr(main, "revoke_coach_recognition_for_sanction", recognition)
    background = BackgroundTasks()
    admin = AuthUser(id="admin")
    payload = AdminSanctionCreateRequest(user_id="target", kind="messaging", duration_hours=24, reason="Spam", report_id="case-0")
    result = asyncio.run(main.admin_create_sanction(payload, background, admin))
    assert result["id"] == "measure" and result["profile"]["display_name"] == "Ana"
    assert store.reports[0]["status"] == "reviewing"
    assert store.audit[0]["entity_id"] == "measure"
    assert sorted(calls) == ["published", "recognition"]
    asyncio.run(background())
    assert calls[-1] == "processed"
    for case in ("case-0", "case-1"):
        with pytest.raises(HTTPException) as error:
            asyncio.run(main.admin_create_sanction(payload.model_copy(update={"report_id": case}), BackgroundTasks(), admin))
        assert error.value.status_code == 409
    assert len(store.actions) == 1
