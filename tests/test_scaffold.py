import pytest
from fastapi.testclient import TestClient
from app.main import app
from detect.alert import Alert, Severity
from sim.register_map import REGISTERS, BY_TAG, Kind


def test_healthz():
    with TestClient(app) as c:
        r = c.get("/healthz")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_register_map_integrity():
    assert [r.addr for r in REGISTERS] == sorted(r.addr for r in REGISTERS)
    for r in REGISTERS:
        assert r.lo <= r.hi
        if r.kind is Kind.SENSOR:
            assert r.to_raw(r.hi) <= 65535
    assert BY_TAG["LIT101"].to_eng(BY_TAG["LIT101"].to_raw(500)) == 500


def test_alert_validation_and_label_not_serialised():
    a = Alert(1.0, 3, "L3.x", Severity.HIGH, 0.9, "LIT101", "a", "b", "why", true_label="fdi")
    assert "true_label" not in a.to_dict()
    with pytest.raises(ValueError):
        Alert(1.0, 9, "x", Severity.LOW, 0.5, None, None, None, "")
    with pytest.raises(ValueError):
        Alert(1.0, 1, "x", Severity.LOW, 1.5, None, None, None, "")
