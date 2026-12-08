# kardinal (TypeScript)

TypeScript SDK for the Kardinal route-optimization API: submit a plan,
follow its optimization, retrieve the solution, update it to re-optimize.

```bash
npm install @kardinal-ai/sdk                 # library only
npm install @kardinal-ai/sdk commander       # + the `kardinal` command
```

The package is published as `@kardinal-ai/sdk`, and the command is
`kardinal`. Node.js 22 or later.

Do you write code with an AI coding agent? The docs page "Start here if
you're an AI agent" holds the modeling rules for a plan. That page lists
the questions to ask the business whose tours you plan before a plan is
built, such as the break rules and how strict the time windows are.
The address
https://developers.kardinal.ai/getting-started/agent-modeling-checklist.md
returns its full text as plain Markdown.

Run `npx kardinal init` at the
root of your repository. It writes a skill for the agent, with the pitfalls
of this SDK and links to the modeling rules. Claude Code reads it from
`.claude/skills/kardinal-typescript/SKILL.md`, and Codex and Mistral Vibe
read it from `.agents/skills/kardinal-typescript/SKILL.md`. The command
needs `commander`, as the install line above shows.

Documentation: https://developers.kardinal.ai/sdks/overview (SDK guides and reference)
and https://developers.kardinal.ai (the API itself).

Changelog: https://developers.kardinal.ai/sdks/typescript/changelog (what changes in
each release of this SDK) and https://developers.kardinal.ai/reference/changelog
(what changes in the API itself).

## Quickstart

You need an API key. Sign up on the Console (https://console.kardinal.ai),
then generate a key for your `sandbox` agency under **API Keys**. A sandbox
key consumes no credits. The Console shows the key only once, so copy it
right away. https://developers.kardinal.ai/guides/authentication has the
details. The SDK reads the key from the `KARDINAL_API_KEY` environment
variable:

```bash
export KARDINAL_API_KEY="<your sandbox API key>"
npx kardinal auth check   # optional, needs commander: shows the key's host and agency
```

Keep the key out of your source code. To pass it another way, or to switch
to a production key, see the Configuration section below.

```ts
import { Kardinal, examples } from "@kardinal-ai/sdk";

const k = new Kardinal(); // KARDINAL_API_KEY
const plan = await k.routing.plans.submit(examples.smallDeliveryPlan());
const solution = await k.routing.solutions.wait(plan.id); // returns in ~20s
```

`wait`, not `get`, on purpose: the API is asynchronous. Right after `submit`,
`get` rejects with `KardinalNotFoundError` (404) while the plan is still
waiting or being processed, then returns whatever the engine has found so
far, which can be empty or incomplete until the optimization is over.
`wait` returns once it is.

For a larger, realistic plan, `examples.coldChainPlan()` and
`examples.parcelExpressPlan()` return the plans of the
[cold-chain](https://developers.kardinal.ai/case-studies/cold-chain-last-mile)
and [parcel express](https://developers.kardinal.ai/case-studies/parcel-express)
case studies, as typed objects to adapt to your data. Their content follows
the published pages and may change in any release.
If your code works with `Resource` and `PlanCreate`, pass the plan through
`parsePlanCreate()` (`import { parsePlanCreate } from "@kardinal-ai/sdk"`),
which fills in the defaults those types require (`priority`,
`lateDeparture` and `sharedCapacities`).

## API reference

All methods hang off the client: `const k = new Kardinal()`. Every one of
them returns a `Promise`, except `iterAll()`, an async iterator.

| Method | HTTP call | What it does |
|---|---|---|
| `k.routing.plans.submit(plan)` | `POST /plans` | Validates the plan locally (throws a `ZodError` listing every problem, before anything is sent), then creates it (no `id`: the server assigns it) and starts its optimization. Consumes credits. Returns the `Plan`, with `.warnings`. |
| `k.routing.plans.get(planId)` | `GET /plans/{id}` | Returns the plan as currently stored. |
| `k.routing.plans.update(plan, { force: false })` | `PUT /plans/{id}` | Replaces the whole plan (anything left out is removed; fields this SDK version doesn't know, read by `get()`, are kept and sent back). The version increments, and the plan is re-optimized, only if the plan actually changed; an identical update is a free no-op. `force: true` unarchives an archived plan first. |
| `k.routing.plans.replace(planId, plan, { force: false })` | `PUT /plans/{id}` | Replaces the stored plan with a new plan input, the one `submit()` takes, so you don't need to read the plan first (see "Full walkthrough"). Returns the `Plan`, with `.warnings`. |
| `k.routing.plans.delete(planId)` | `DELETE /plans/{id}` | Permanently deletes the plan and its solution; any optimization in progress is stopped. |
| `k.routing.plans.list({ page: 1, itemsPerPage: 20, archived: "excluded" })` | `GET /plans` | Returns one `Page` of plans, in their light form (`PlanLight`). |
| `k.routing.plans.iterAll({ archived: "excluded" })` | `GET /plans`, every page | Iterates over every plan (`for await`). |
| `k.routing.plans.start(planId, { force: false })` | `PUT /plans/{id}/running` | Restarts the optimization of the current version, without changing its data or version. |
| `k.routing.plans.stop(planId, { force: false })` | `PUT /plans/{id}/running` | Stops the optimization, without changing the plan's data or version. |
| `k.routing.plans.getStatus(planId)` | `GET /plans/{id}/state` | Returns the plan's current `PlanState`: `waiting`, `processing`, `optimizing`, `optimized`, `stopped`, `interrupted`, ... |
| `k.routing.solutions.wait(planId, timeoutMs?)` | `GET /plans/{id}/state`, then `/solution` | Waits until the current version stops optimizing, then returns its solution (see below). |
| `k.routing.solutions.get(planId)` | `GET /plans/{id}/solution` | Returns the current best solution right away, without waiting. |
| `k.routing.solutions.getObjectives(planId)` | `GET /plans/{id}/solution/objectives` | Returns only the value of each objective, without the tours. |

A `Page` has `items`, `page`, `totalPages`, `total`, `nextPage` (`null` on
the last page), `previousPage` (`null` on the first page) and
`itemsPerPage`. Asking for a page past the last one returns the last page:
`.page` gives the page actually returned.

`parsePlanCreate(data)` runs the same local validation as `submit()`
without sending anything, and returns the plan with its defaults applied.

### How `wait()` works

- It polls `getStatus()` every 10 seconds at first, stretching to every 60
  seconds on long optimizations, and fetches the solution only once the plan
  is done. It never sleeps through the whole `maxOptimizationDuration`: the
  engine stops on its own once it stops finding improvements.
- The returned solution's `finalState` tells how the optimization ended:
  `optimized`, or `interrupted` / `stopped` when it was cut short (stopped,
  replaced by a newer version, or given up by the engine). Check it before
  treating the result as final.
- It rejects with `KardinalOptimizationError` when it has no solution to
  return: `NO_SOLUTION` (the plan ended without one for this version),
  `PLAN_SUPERSEDED` (a newer version was pushed meanwhile), or
  `OPTIMIZATION_STALLED` (still optimizing 5 minutes past its
  `maxOptimizationDuration`: the engine most likely crashed). A plan deleted
  while waiting rejects with `KardinalNotFoundError`.
- `timeoutMs` (milliseconds) is a hard limit that rejects with
  `KardinalTimeoutError`, after checking the state one last time.
- It's meant for scripts and notebooks. A server tracking many plans should
  schedule its own `getStatus()` calls instead of waiting, and like any
  manual tracking, **poll no more than once every 10 seconds per plan**.

## Configuration

`new Kardinal({ apiKey, baseUrl, timeoutMs: 30_000, maxRetries: 3 })`

| | option | env var | default |
|---|---|---|---|
| `apiKey` | `new Kardinal({ apiKey: "<your API key>" })` | `KARDINAL_API_KEY` | *(required: throws `MissingApiKeyError` if none is found)* |
| `baseUrl` | `new Kardinal({ baseUrl: "https://..." })` | `KARDINAL_BASE_URL` | `https://app.kardinal.ai/api/v2` |

The option wins over the environment variable, which wins over the
default. `apiKey: ""` throws `EmptyApiKeyError` rather than silently
falling back to the environment variable.

An API key is valid only against the host it was issued for. Sent to a
different host it is rejected as though the key itself were invalid, so the
error points at the key rather than the address. Set `baseUrl` (or
`KARDINAL_BASE_URL`) to the host the key belongs to.

`k.whoami()` checks the key at startup. It makes one free read, retried like
any read. It returns the host the key was checked against and the agency the
key resolves to, so you can compare them with your own configuration:

```ts
const who = await k.whoami(); // { baseUrl, agencyId }
console.log(who.baseUrl, who.agencyId); // agencyId is null when the API names none
```

`timeoutMs` (milliseconds) is each request's timeout: one deadline for the
whole request, reading the response included. `maxRetries` is how many times a read, `update()`, `replace()`, `delete()`,
`start()` or `stop()` is retried after a network error, a `429` or a `5xx`;
`submit()` is never retried (see "Good to know" below).

`onWarning` receives two kinds of message. The first kind is what
`update()` can only warn about: a key that looks like a typo on a plan this
client never read, and so cannot check exactly. The second kind is the
amendments the API reports when it accepts a plan (see "Warnings" below).
`submit()`, `update()` and `replace()` pass those to `onWarning` too, one line
per kind of warning, and an empty list as the second argument. A sandbox
plan, for example, gets one line saying that distances are crow-fly.

`onWarning` defaults to `console.warn`. Pass your own logger to route the
lines into a real log pipeline, or a no-op to stay quiet:

```ts
const quiet = new Kardinal({ onWarning: () => {} });
```

A no-op also hides the typo warnings of `update()`, because the same handler
receives both kinds. A typo warning has a non-empty `fields` list, and an API
warning has an empty one. This handler keeps the typo warnings and drops the
API ones:

```ts
const typosOnly = new Kardinal({
  onWarning: (message, fields) => {
    if (fields.length > 0) console.warn(message);
  },
});
```

A failing handler never loses a plan. If your `onWarning` throws, or returns
a promise that rejects, the SDK catches the failure and writes it with
`console.error`. The call still returns the plan, because the API has already
accepted it. This applies to the warnings of the API.

The wording of these lines is meant for humans and may change in any release.
A program that needs the amendments reads `plan.warnings`.

There's nothing to close: requests go through Node's built-in `fetch`,
with no connection pool of the SDK's own.

## Full walkthrough

```ts
import { Kardinal, KardinalValidationError } from "@kardinal-ai/sdk";
import type { PlanCreateInput } from "@kardinal-ai/sdk";

const k = new Kardinal({ timeoutMs: 30_000, maxRetries: 3 });

// A resource's workingTimeWindow in the past isn't a meaningful plan to
// optimize — computing "tomorrow" here keeps this example runnable as-is,
// rather than pinning a calendar date that goes stale.
const tomorrow = new Date();
tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
tomorrow.setUTCHours(8, 0, 0, 0);
const evening = new Date(tomorrow.getTime() + 10 * 60 * 60 * 1000);

const planInput: PlanCreateInput = {
  tz: "Europe/Paris",
  maxOptimizationDuration: "PT5M",
  resources: [
    {
      id: "truck-1",
      vehicleProfile: { type: "car" },
      workingTimeWindow: { begin: tomorrow.toISOString(), end: evening.toISOString() },
    },
  ],
  orders: [
    {
      id: "order-1",
      stops: [{ type: "single", id: "stop-1", position: { lat: 48.8566, lon: 2.3522 } }],
    },
  ],
};

let plan;
try {
  plan = await k.routing.plans.submit(planInput); // the server assigns `id`
} catch (e) {
  if (e instanceof KardinalValidationError) {
    console.log(e.code); // INVALID_VALUE, ID_NOT_UNIQUE, ...
    console.log(e.errors); // every error, not just the first
  }
  throw e;
}

const solution = await k.routing.solutions.wait(plan.id); // resolves once it's done
console.log(solution.finalState); // optimized, or interrupted/stopped if cut short
for (const tour of solution.tours ?? []) {
  // tours is absent when no stop could be planned
  console.log(tour.resourceId, tour.wayPoints?.length);
}

// manual tracking instead of waiting, what a server tracking many plans
// should do (no more than one call every 10 seconds per plan)
const objectives = await k.routing.solutions.getObjectives(plan.id); // objective values only
const status = await k.routing.plans.getStatus(plan.id);

// re-optimize: same id; the version increments only if the plan changed
// (an identical update is a free no-op)
plan.orders = [
  ...(plan.orders ?? []),
  { id: "order-2", priority: 0, stops: [{ type: "single", id: "stop-2", position: { lat: 48.86, lon: 2.35 } }] },
];
plan = await k.routing.plans.update(plan);
```

To update a plan you didn't read with `get()`, for example one you rebuild
from your own data, call `replace()` with a new plan input:

```ts
const newInput: PlanCreateInput = {
  ...planInput,
  orders: [
    ...planInput.orders!,
    { id: "order-2", stops: [{ type: "single", id: "stop-2", position: { lat: 48.86, lon: 2.35 } }] },
  ],
};
plan = await k.routing.plans.replace(plan.id, newInput); // same id, version + 1
```

`replace()` sends the same body as `submit()`, so a plan created by `submit()`
keeps its version when you replace it with the same input. A plan created
from raw JSON, without the defaults this SDK adds (`priority`,
`lateDeparture` and `sharedCapacities`), gets one extra version on its first
`replace()`. After that, the plan stays stable.

A plan has no top-level list of stops: stops live inside `Order.stops[]`,
and `Plan.orders[]` is the list of orders. An `Order` groups one or more
stops that must be planned onto the same resource (for example a pickup and
its delivery).

## Errors

```
KardinalError
├── KardinalAuthError           NOT_AUTHENTICATED (401): missing, invalid or expired key;
│                               also a 403 "the token is invalid": revoked or regenerated key
├── KardinalLimitError          a 403 (NOT_ALLOWED) recognised as a limit: plan size,
│                               optimization quota, or insufficient credits
├── KardinalForbiddenError      any other 403: read `.details`
├── KardinalValidationError     the 7 codes under 400, with the full error list; also a 403
│                               for an archived plan updated, stopped or restarted without `force`
├── KardinalNotFoundError       NOT_FOUND: raised on every 404, including reads
├── KardinalRateLimitError      429: temporary overload, retry after a pause
├── KardinalServerError         INTERNAL_SERVER_ERROR, or any other 5xx
├── KardinalTimeoutError        solutions.wait()'s hard `timeoutMs` elapsed
├── KardinalOptimizationError   solutions.wait() has no solution to return: NO_SOLUTION,
│                               PLAN_SUPERSEDED, OPTIMIZATION_STALLED (engine crashed)
├── KardinalConnectionError     DNS/connection/read failure, no HTTP response at all
└── UnknownFieldError           a key no schema declares, thrown before sending
                                (submit: any; update: one the server didn't send)
```

`UnknownFieldError` is the one thrown without a request being made. Most
plan fields are optional, and the API drops a key it doesn't know without
an error: `operationDurationn` would leave the stop with no service time,
`requiredSkills` spelled wrong would let any resource serve the order, and
the plan would still come back valid. So `submit()` lists every such key
with its path and refuses to send:

```
Unknown field(s) in the plan:
  plan.resources[0].maxWorkingDurationn       (did you mean maxWorkingDuration?)
  plan.orders[0].stops[0].operationDurationn  (did you mean operationDuration?)
See https://developers.kardinal.ai/sdks/errors-and-warnings#client-side-errors
```

`update()` sorts them by where they came from. One the server sent is a
field the API added after this SDK version: it is sent back untouched, since
a full replacement would otherwise delete it. One you added is a typo, and
throws. On a plan this SDK never read — rebuilt from JSON, or loaded from a
file — there is nothing to sort by, so it only warns, and only for a key
close to a real field.

If the API gains a field before this SDK knows it, name it to send it
anyway — everything else stays checked:

```ts
await k.routing.plans.update(plan, { allowUnknown: ["aFieldAddedByTheApi"] });
```

`update()`'s exact check needs the plan to have been read by the same
client, in this process — it remembers, per plan id, which unknown keys the
server sent. A plan read elsewhere falls back to the warning, which goes to
`onWarning` (see Configuration above).

The CLI works the same way: `plans update` reads the stored plan first to
borrow its provenance, so a typo in an edited file is refused rather than
sent. And `--allow-unknown NAME`, repeatable, is the command-line form of
`allowUnknown` on `plans submit`, `plans update` and `plans validate`.

A name listed there is allowed **anywhere in the plan**, not only on the
object you had in mind — so prefer a distinctive name over a common one
like `priority`, which would stop being checked on every resource, order
and stop at once.

All of them are importable from `@kardinal-ai/sdk` itself
(`import { KardinalNotFoundError } from "@kardinal-ai/sdk"`), as are
`MissingApiKeyError` and `EmptyApiKeyError` (both `KardinalError`s, thrown
by `new Kardinal()` without a usable key) and the `Page` type, what
`plans.list()` returns. A plan that fails local validation throws a
`ZodError` (from `zod`) instead, before any request.

Every error carries `.code`, `.status`, `.requestId`, `.retryable`,
`.warnings`, `.errors` and `.details`. `.errors` is every error object of
the response; `.details` is the `properties.details` of the error `.code`
came from, the only way to tell apart errors that share a code.

The message of a `KardinalAuthError`, a `KardinalValidationError`, a
`KardinalLimitError`, a `KardinalForbiddenError` and an `UnknownFieldError`
ends with a link to the page of the docs that explains it. The rest of the
message is the API's own text.

The API answers every refusal with a 403 `NOT_ALLOWED`, so the SDK sorts a
403 by what the response carries. `KardinalLimitError` is what a 403 becomes
when a limit was hit, and `.details` says which one. Two 403s are not limits
and are recognised by the exact text of their `.details`: `the token is
invalid` (a revoked or regenerated key) raises `KardinalAuthError`, and
`Cannot update an archived plan, except with the 'force' query param` raises
`KardinalValidationError`: add `force: true` to the request. The second one
has no field path in `.errors`. Any other 403, including a rejected scope or
claim, raises `KardinalForbiddenError`: the SDK couldn't tell what it is, so
it doesn't call it a limit, and `.details` holds the API's own explanation.
For a plan-size limit (too many resources, orders or
stops, or more than 4 stops in an order without `successiveStops`),
`.errors` also holds one `INVALID_VALUE` entry per exceeded limit, whose
`properties.path` and `properties.details` name the field and the allowed
value: shrink the plan. For the daily/monthly quota, wait or ask for a
higher one; for credits, top them up.

```ts
import { KardinalLimitError } from "@kardinal-ai/sdk";

try {
  plan = await k.routing.plans.submit(planInput);
} catch (e) {
  if (!(e instanceof KardinalLimitError)) throw e;
  console.log(e.details); // which limit was hit
  console.log(e.errors); // for a plan-size limit, the field and the allowed value
}
```

`KardinalRateLimitError` (429) signals a temporary overload, not a quota: it
comes with an empty body and, today, no `Retry-After` header — the SDK
honours one if the API ever sends it, and otherwise backs off on a jittered
schedule of its own. Reads, `update()`, `delete()`, `start()`, `stop()` and
`wait()` retry it automatically; `submit()` doesn't, so retry it yourself
after a pause.

`.retryable` is computed by the SDK and means "retrying is safe and may
succeed": true for a `429`, and for a `5xx` or a connection error, except
when a `submit()` may have reached the server (the plan may then already
exist: check with `list()` before submitting again). An unrecognized `code`
falls back to the family matching the HTTP status rather than disappearing,
since the API may add new codes in a non-breaking release. `.warnings` is
usually empty: it's populated when a rejected payload had already been
amended (a value clamped, crow-fly distances forced, ...) before the error
that rejected it was found.

## Warnings

When the API accepts a plan but amends part of it, `submit()`,
`update()` and `replace()` return the amendments in `.warnings`:

```ts
plan = await k.routing.plans.submit(planInput);
for (const warning of plan.warnings) {
  const path = warning.properties?.path ?? ""; // e.g. maxOptimizationDuration, when the API clamped it
  const stored = path.split(".").reduce<any>((value, key) => value?.[key], plan);
  console.log(path, stored); // the value the API kept, e.g. PT5S
}
```

Read them from that return value: warnings aren't stored with the plan, so
a later `get()` never returns them, only the amended value.

Every amendment currently has the code `INVALID_VALUE` and the message
`The field value is not valid.`, the same as a validation error. The code
and the message don't tell you what happened. Only `properties.path` does,
and it is stable. The text in `properties.details` is not stable. The API
writes it in English, and it contains the internal id of your agency.
Don't show `details` or `message` to the planner. Build your own message
from the path and from the value stored at that path in the returned plan,
as the loop above does. https://developers.kardinal.ai/sdks/errors-and-warnings#warnings-on-successful-calls
lists the paths the API uses today.

Warnings carried by a rejected plan aren't passed to `onWarning`, because the
call throws an error instead. For the rest, see `onWarning` under
Configuration.

## The CLI

```
kardinal auth check                    confirms the API key works, and shows its host and agency
kardinal version

kardinal routing plans submit <file> | get <id> | update <file> | delete <id>
kardinal routing plans list | start <id> | stop <id> | status <id>
kardinal routing plans validate <file> local only, no API call, no credits
  --allow-unknown <name>               repeatable, on submit | update | validate
kardinal routing solutions get <id> | objectives <id> | wait <id>

kardinal routing demo                  submits the example plan, waits for it
kardinal init                          writes the same skill to .claude/skills/kardinal-typescript/SKILL.md (Claude Code) and .agents/skills/kardinal-typescript/SKILL.md (Codex, Mistral Vibe); run it at the repository root
```

JSON output when stdout isn't a terminal, or with `--json`; a readable table
otherwise. Error output is always JSON, regardless of `--json` or the
terminal, since it's the one output shape a caller is most likely to parse
programmatically. Exit codes: `0` success, `1` business error, `2` usage
error. The CLI reads the same `KARDINAL_API_KEY` / `KARDINAL_BASE_URL` as
`new Kardinal()` (see Configuration above), with no `--api-key` flag, so a
key never lands in shell history or the process list. `solutions wait` takes
`--timeout <seconds>`, and prints how the optimization ended as
`finalState`, like the API's other fields.

`commander` (the CLI's argument parser) is a peer dependency, not a hard
one: `npm install @kardinal-ai/sdk` alone doesn't pull it in, and the
`kardinal` command needs `commander` installed alongside it. Without it,
the command prints the `npm install` line to run and exits with code `2`.

## Good to know

- **`submit()` is never retried automatically**, not even after a network
  error or a `5xx`: the API has no idempotency key, so a retry could create
  the plan twice. Reads, `update()`, `replace()`, `delete()`, `start()` and `stop()` are
  retried. Replaying the same `update()` or `replace()` is harmless. An
  identical call keeps the same version and isn't billed.
- **`maxOptimizationDuration` is capped by your agency.** A value above the
  cap is clamped to it, and `submit()`, `update()` and `replace()` report it in `.warnings`.
  By default: 5 seconds in the sandbox (also the default when omitted); in
  production, 15 minutes when omitted and 6 hours at most. The engine stops
  earlier on its own once it stops finding improvements.
- **In the sandbox, distances are crow-fly**: road routing is replaced, and
  each resource's `vehicleProfile` gets a warning saying so.
- **The SDK identifies itself** in two headers on every request:
  `User-Agent` (SDK version, Node.js version, OS and architecture, and the
  version of `undici`, Node's `fetch`, plus `cli` for calls made by the
  `kardinal` command) and `X-Kardinal-Client` (SDK version). Nothing
  personal: no hostname, user or key.
- **It targets Node.js.** Browsers aren't supported: some `fetch`
  implementations drop the `User-Agent` header.
- **`.requestId` is usually `null`**: it's only set when the server happens
  to send an `X-Request-Id` response header.
- **`getStatus()` returns a `PlanState`** (a single value), not the
  detailed `PlanStatus` object embedded in `Plan.status`; a state this SDK
  version doesn't know yet comes back as its raw string.
- **`getObjectives()` returns a plain array** of `SolutionObjective`, with a
  `.warnings` property attached.
- **`start()` / `stop()` return a `PlanReference`** (`agencyId`, `planId`,
  `planVersion`, `warnings`): the plan's current version, which starting or
  stopping doesn't change.

## License

MIT.
