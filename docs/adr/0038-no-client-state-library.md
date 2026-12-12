---
status: accepted
date: 2026-12-12
decision-makers: project maintainer
---

# No client state library

## Context and Problem Statement

The frontend tests answer every api request with fakes (`FakeApi`, `FakeThreads`) that replace `fetch`. A client state library such as Redux could be expected to reduce that faking, by letting tests put the UI in a state directly. Should the frontend adopt one?

Almost all state in the frontend is server state: the Library, Documents, Passages and Conversations are read with TanStack Query, and Answers stream through LangGraph's `useStream` ([ADR-0017](0017-streaming-with-langchain-event-streaming.md)). Client state is a few component states (which dialog is open, whether an action is busy, whether the help panel is open, the Question being typed) and the notifications context.

## Decision Drivers

* Testability: fewer, simpler fakes; tests that run the real application code.
* Simplicity: no second cache or store to keep consistent with the server.
* Maturity and licensing of any added dependency.

## Considered Options

* Keep server state in TanStack Query and client state in components and contexts
* Redux Toolkit (with RTK Query for server state)
* Zustand

## Decision Outcome

Chosen option: "Keep server state in TanStack Query and client state in components and contexts", because a store would not remove the fakes, and the existing fake at the `fetch` boundary is already the cheapest seam.

* The data a test needs still comes from the api, whichever library holds it: with Redux, or RTK Query, the tests would still answer the same requests.
* The `fetch`-level fakes run the whole application code, and the screenshot tests ([ADR-0037](0037-quality-gates-with-screenshot-tests-of-the-ui.md)) reuse them unchanged.
* Where a test must start from a given state, TanStack Query can be seeded (`queryClient.setQueryData`) without a new library.

### Consequences

* Good, because there is one cache of server state, no store boilerplate, and no new dependency.
* Good, because tests keep a single fake for the api.
* Bad, because client state that grows and is shared across pages would need a context, or this decision revisited.

### Confirmation

Code review: no client state library in `frontend/package.json`; api data read through TanStack Query or `useStream`.

## Pros and Cons of the Options

### Redux Toolkit

* Good, because it is mature (MIT) and its devtools show every change of state.
* Bad, because it adds a store, slices and actions for state that is almost all server state, and either a second cache beside TanStack Query or a migration of it to RTK Query.
* Bad, because tests would still fake the api.

### Zustand

* Good, because it is small (MIT) and has little boilerplate.
* Bad, because it manages client state only, which the app barely has; the api fakes stay as they are.
