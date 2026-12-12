"""Records the example traces: starts a capture session on a Longpole server,
runs the four shop services pointed at it, sends one slow and one fast checkout,
and saves each trace as the OTLP JSON the server hands back.

    uv run python record.py http://127.0.0.1:8791 ../../web/src/examples
"""

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx

API = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8791"
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else ".")
HERE = Path(__file__).parent


def main() -> None:
    session = httpx.post(f"{API}/api/sessions").raise_for_status().json()
    auth = {"Authorization": f"Bearer {session['token']}"}
    env = {
        **os.environ,
        "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT": session["ingestUrl"],
        "OTEL_EXPORTER_OTLP_TRACES_HEADERS": f"Authorization=Bearer {session['token']}",
    }
    services = [
        subprocess.Popen([sys.executable, str(HERE / "shop.py"), name], env=env)
        for name in ("storefront", "inventory", "shipping", "payments")
    ]
    try:
        wait_until_up()
        recorded = {}
        for name, params in (("slow-checkout", {}), ("fast-checkout", {"fast": "true"})):
            # A warm-up request first, so imports and connection setup do not land
            # in the recorded one.
            httpx.post("http://127.0.0.1:9101/checkout", params=params, timeout=10).raise_for_status()
            time.sleep(0.4)
            before = {t["traceId"] for t in list_traces(auth)}
            httpx.post("http://127.0.0.1:9101/checkout", params=params, timeout=10).raise_for_status()
            recorded[name] = wait_for_new_trace(auth, before)
        time.sleep(2)  # let the receipt span and the batch exporters flush
        for name, trace_id in recorded.items():
            doc = httpx.get(f"{API}/api/sessions/{session['id']}/traces/{trace_id}", headers=auth).raise_for_status().json()
            path = OUT / f"{name}.json"
            path.write_text(json.dumps(doc, indent=1) + "\n")
            spans = sum(len(s["spans"]) for rs in doc["resourceSpans"] for s in rs["scopeSpans"])
            print(f"{path}: {spans} spans")
    finally:
        for p in services:
            p.terminate()
        httpx.delete(f"{API}/api/sessions/{session['id']}", headers=auth)


def list_traces(auth: dict) -> list[dict]:
    sessions = httpx.get(f"{API}/api/sessions/{auth_session(auth)}/traces", headers=auth)
    return sessions.raise_for_status().json()["traces"]


def auth_session(auth: dict) -> str:
    return auth["Authorization"].split("_")[1]


def wait_for_new_trace(auth: dict, before: set[str]) -> str:
    for _ in range(40):
        time.sleep(0.25)
        new = [t for t in list_traces(auth) if t["traceId"] not in before and t["rootName"].startswith("POST")]
        if new:
            return new[0]["traceId"]
    raise SystemExit("the checkout trace never arrived")


def wait_until_up() -> None:
    for port in (9101, 9102, 9103, 9104):
        for _ in range(100):
            try:
                httpx.get(f"http://127.0.0.1:{port}/docs", timeout=0.5)
                break
            except httpx.TransportError:
                time.sleep(0.1)


if __name__ == "__main__":
    main()
