"""A small shop made of four services, each its own process and its own
OpenTelemetry resource, so the traces it produces look like a real system's.

    storefront  POST /checkout          the request a shopper waits on
    inventory   GET  /stock             checks every line of the cart
    shipping    GET  /quote             prices delivery for the cart's weight
    payments    POST /charge            a card network that refuses the first try

What is simulated, and how (so nobody mistakes the numbers for a benchmark):
- The database is SQLite in memory. Each query sleeps DB_ROUND_TRIP first to stand
  in for a network hop to a real database server.
- Shipping and payments sleep for a fixed time to stand in for slow third parties.
- Payments fails the first attempt for every order with a 503, so the storefront
  retries after a short backoff.
Everything else (the calls, the spans, the context propagation, the export) is the
OpenTelemetry Python SDK doing what it does in production.

/checkout is the slow version: it loads the cart one product at a time (N+1) and
asks inventory and shipping one after the other. /checkout?fast=1 is the same work
with one query for the cart and the two calls made together.
"""

import asyncio
import os
import sqlite3
import sys
import time

import httpx
from fastapi import FastAPI, HTTPException, Request
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

SERVICE = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("SHOP_SERVICE", "storefront")
PORTS = {"storefront": 9101, "inventory": 9102, "shipping": 9103, "payments": 9104}
DB_ROUND_TRIP = 0.004

provider = TracerProvider(resource=Resource.create({"service.name": SERVICE, "deployment.environment": "demo"}))
# Endpoint and the Authorization header come from the standard variables:
# OTEL_EXPORTER_OTLP_TRACES_ENDPOINT and OTEL_EXPORTER_OTLP_TRACES_HEADERS.
provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(), schedule_delay_millis=500))
trace.set_tracer_provider(provider)
tracer = trace.get_tracer("shop")
HTTPXClientInstrumentor().instrument()

app = FastAPI()
FastAPIInstrumentor.instrument_app(app, exclude_spans=["receive", "send"])


def url(service: str, path: str) -> str:
    return f"http://127.0.0.1:{PORTS[service]}{path}"


# The storefront's database

db = sqlite3.connect(":memory:", check_same_thread=False)
db.executescript(
    """
    create table products (id integer primary key, name text, price_cents integer, weight_g integer);
    create table cart_lines (cart_id integer, product_id integer, quantity integer);
    """
)
for i in range(1, 41):
    db.execute("insert into products values (?, ?, ?, ?)", (i, f"Product {i}", 500 + i * 37, 120 + i * 11))
for product in (3, 7, 8, 12, 15, 21, 22, 30, 33, 38):
    db.execute("insert into cart_lines values (1, ?, 1)", (product,))


def query(sql: str, params: tuple = ()) -> list[tuple]:
    with tracer.start_as_current_span(
        sql.split()[0].upper() + " " + sql.split(" from ")[1].split()[0],
        kind=trace.SpanKind.CLIENT,
        attributes={"db.system.name": "sqlite", "db.query.text": sql},
    ):
        time.sleep(DB_ROUND_TRIP)
        return db.execute(sql, params).fetchall()


if SERVICE == "storefront":

    @app.post("/checkout")
    async def checkout(fast: bool = False) -> dict:
        lines = query("select product_id, quantity from cart_lines where cart_id = ?", (1,))
        if fast:
            ids = [p for p, _ in lines]
            marks = ", ".join("?" * len(ids))
            products = query(f"select id, price_cents, weight_g from products where id in ({marks})", tuple(ids))
        else:
            products = [query("select id, price_cents, weight_g from products where id = ?", (p,))[0] for p, _ in lines]
        total = sum(price for _, price, _ in products)
        weight = sum(w for _, _, w in products)

        async with httpx.AsyncClient(timeout=5) as client:
            stock_call = client.get(url("inventory", "/stock"), params={"ids": ",".join(str(p) for p, *_ in products)})
            quote_call = client.get(url("shipping", "/quote"), params={"grams": weight})
            if fast:
                stock, quote = await asyncio.gather(stock_call, quote_call)
            else:
                stock = await stock_call
                quote = await quote_call
            stock.raise_for_status()
            quote.raise_for_status()

            amount = total + quote.json()["cents"]
            for attempt in range(3):
                charge = await client.post(url("payments", "/charge"), json={"order": 1, "cents": amount, "attempt": attempt})
                if charge.status_code < 500:
                    break
                await asyncio.sleep(0.05 * (attempt + 1))
            charge.raise_for_status()

        # Fire and forget: the task inherits the trace context, so its span is a
        # child of this request that keeps running after the response is sent.
        task = asyncio.create_task(send_receipt(amount))
        pending.add(task)
        task.add_done_callback(pending.discard)
        return {"order": 1, "cents": amount}

    pending: set[asyncio.Task] = set()

    async def send_receipt(cents: int) -> None:
        # Runs after the response has gone: the shopper never waits for it.
        with tracer.start_as_current_span("send receipt email", kind=trace.SpanKind.PRODUCER):
            await asyncio.sleep(0.09)


if SERVICE == "inventory":
    stock_levels = {i: 5 + i % 7 for i in range(1, 41)}

    @app.get("/stock")
    async def stock(ids: str) -> dict:
        with tracer.start_as_current_span("check warehouse levels"):
            await asyncio.sleep(0.035)
            return {"available": {i: stock_levels.get(int(i), 0) > 0 for i in ids.split(",")}}


if SERVICE == "shipping":

    @app.get("/quote")
    async def quote(grams: int) -> dict:
        with tracer.start_as_current_span("carrier rate lookup", kind=trace.SpanKind.CLIENT):
            await asyncio.sleep(0.06)
        return {"cents": 450 + grams // 100 * 25}


if SERVICE == "payments":

    @app.post("/charge")
    async def charge(request: Request) -> dict:
        body = await request.json()
        with tracer.start_as_current_span("card network authorise", kind=trace.SpanKind.CLIENT) as span:
            await asyncio.sleep(0.03 if body["attempt"] == 0 else 0.12)
            if body["attempt"] == 0:
                span.set_status(trace.Status(trace.StatusCode.ERROR, "issuer unavailable"))
                raise HTTPException(503, "issuer unavailable")
        return {"authorised": True}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=PORTS[SERVICE], log_level="warning")
