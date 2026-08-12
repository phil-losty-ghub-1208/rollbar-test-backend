# rollbar-test-backend

Express API with intentional bugs, used to generate errors for testing [Rollbar](https://rollbar.com).

Pairs with the `rollbar-test-frontend` repo, which has buttons that call these endpoints.

## Setup

```bash
npm install
npm start
```

The server listens on `http://localhost:3000`.

Set `ROLLBAR_ACCESS_TOKEN` and `ROLLBAR_ENVIRONMENT` in your environment or a local `.env`
file to configure Rollbar.

Intentional bug endpoints are disabled by default and return `404` with
`{"error":"Not found"}`. Enable them only for controlled local or demo use:

```bash
ENABLE_BUG_ENDPOINTS=true npm start
```

## Endpoints

### Working

| Endpoint | Behavior |
|---|---|
| `GET /api/health` | Health check |
| `GET /api/messages` | Returns sample JSON |

### Intentional bugs

These endpoints require `ENABLE_BUG_ENDPOINTS=true`.

| Endpoint | Behavior |
|---|---|
| `GET /api/bugs/throw` | Synchronous throw, reported by Rollbar middleware, responds 500 |
| `GET /api/bugs/type-error` | TypeError reading property of `undefined` |
| `GET /api/bugs/null-method` | TypeError calling method on `null` |
| `GET /api/bugs/rejection` | Fires an unhandled promise rejection in the background |
| `GET /api/bugs/async-throw` | Throws inside an async handler (unhandled rejection, request hangs) |
| `GET /api/bugs/handled` | Caught error reported via `rollbar.error()`, responds 500 |
| `GET /api/bugs/warning` | Sends a warning-level item to Rollbar |
| `GET /api/bugs/db` | Simulated database connection failure |
| `GET /api/bugs/random` | 50% chance of throwing |
| `GET /api/bugs/slow` | Responds after 15 seconds (client timeout testing) |
| `GET /api/bugs/crash` | **Crashes the whole process** 1 second after responding |

## Rollbar integration

- `captureUncaught` and `captureUnhandledRejections` are enabled
- `rollbar.errorHandler()` middleware reports any error passed through Express, with request context
- Handled errors and warnings are sent explicitly with `rollbar.error(err, req)` / `rollbar.warning(msg, req)`
- `verbose: true` prints a `Successful api response` line with an occurrence link for every item sent

## Correlating errors with the frontend project

The frontend sends `X-Request-ID` (unique per API call) and `X-Session-ID` (unique per
browser session) headers on every request. A middleware guarantees every request has a
request ID and echoes it back on the response, and the Rollbar `transform` copies both
IDs into every item as `custom.request_id` / `custom.session_id`, plus `person.id` set
to the session ID.

To find the items on both sides of one failure, take the `request_id` from any
occurrence (or from the frontend page log) and run this RQL query in **each** project
(Rollbar -> RQL):

```sql
SELECT * FROM item_occurrence WHERE custom.request_id = 'PASTE-REQUEST-ID-HERE'
```

Use `custom.session_id` instead to pull everything from one browsing session, or open
the People tab — both projects report the same person ID (the session ID), so each
"person" groups one browser session's errors.
