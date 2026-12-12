# 0001: The analysis runs in the browser and the CLI from one TypeScript package

## Context

A trace can carry internal hostnames, SQL, user IDs in URLs and other things people would rather not upload to a stranger's server. The analysis itself needs no network: it is arithmetic over a few thousand spans.

## Decision

All analysis lives in `@longpole/core`, plain TypeScript with no dependencies. The website imports it directly; the CLI runs it with Node (which strips types natively). The server never analyses anything: it stores spans for live capture and hands them back as OTLP JSON, which the browser reads like any pasted file.

## Consequences

- Pasted traces stay in the browser, and the site works with the API down (only live capture needs it).
- There is one implementation of every reader and every finding, so the CLI and the site cannot disagree.
- Very large traces are limited by the browser. 50,000 spans is the cap; the waterfall is virtualised so only visible rows are drawn.
