"""Tests for the optional Prometheus metrics endpoint.

The metrics are registered at import time based on settings, so these checks
run the app in a fresh interpreter with the setting switched on or off.
"""

import os
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

SCRIPT = textwrap.dedent(
    """
    from fastapi.testclient import TestClient
    from src.api.app import app

    client = TestClient(app)
    client.get("/health")
    client.get("/missing-page")
    response = client.get("/metrics")
    print("STATUS", response.status_code)
    print(response.text)
    """
)


def run_app_script(prometheus_enabled: bool) -> str:
    env = {
        "PROMETHEUS_ENABLED": "true" if prometheus_enabled else "false",
        "RATE_LIMIT_ENABLED": "false",
        "PATH": os.environ.get("PATH", ""),
        "SYSTEMROOT": os.environ.get("SYSTEMROOT", ""),
    }
    result = subprocess.run(
        [sys.executable, "-c", SCRIPT],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, result.stderr
    return result.stdout


@pytest.mark.slow
def test_metrics_endpoint_reports_requests():
    output = run_app_script(prometheus_enabled=True)

    assert "STATUS 200" in output
    assert 'blog_generator_http_requests_total{method="GET",path="/health",status="200"} 1.0' in output
    assert 'path="unmatched"' in output
    assert "blog_generator_http_request_duration_seconds_count" in output


@pytest.mark.slow
def test_metrics_endpoint_absent_when_disabled():
    output = run_app_script(prometheus_enabled=False)

    assert "STATUS 404" in output
    assert "blog_generator_http_requests_total" not in output
