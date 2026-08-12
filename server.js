require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const Rollbar = require('rollbar');

const rollbar = new Rollbar({
  accessToken: process.env.ROLLBAR_ACCESS_TOKEN || 'YOUR_POST_SERVER_ITEM_TOKEN',
  captureUncaught: true,
  captureUnhandledRejections: true,
  environment: process.env.ROLLBAR_ENVIRONMENT || 'development',
  verbose: true, // log every item sent to Rollbar, with its occurrence link
  // Copy the correlation IDs sent by the frontend into every item, so
  // frontend and backend occurrences can be matched in Rollbar by
  // custom.request_id / custom.session_id (and grouped by person).
  transform: (payload) => {
    const headers = payload.request && payload.request.headers;
    if (!headers) return;
    payload.custom = Object.assign({}, payload.custom, {
      request_id: headers['x-request-id'],
      session_id: headers['x-session-id'],
    });
    if (headers['x-session-id']) {
      payload.person = { id: headers['x-session-id'] };
    }
  },
});

const app = express();
const PORT = process.env.PORT || 3000;
const bugEndpointsEnabled = process.env.ENABLE_BUG_ENDPOINTS?.toLowerCase() === 'true';

app.use(cors());
app.use(express.json());

// Ensure every request has a request ID (generated here if the client
// didn't send one) and echo it back on the response.
app.use((req, res, next) => {
  req.headers['x-request-id'] = req.headers['x-request-id'] || crypto.randomUUID();
  res.set('X-Request-ID', req.headers['x-request-id']);
  next();
});

// ---------- Working endpoints ----------

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

app.get('/api/messages', (req, res) => {
  res.json([
    { id: 1, text: 'Hello from the backend' },
    { id: 2, text: 'Everything is working... for now' },
  ]);
});

// ---------- Intentional bugs ----------

app.use('/api/bugs', (req, res, next) => {
  if (bugEndpointsEnabled) {
    next();
    return;
  }

  res.status(404).json({ error: 'Not found' });
});

// Synchronous throw — caught by Express, reported by the Rollbar error handler middleware
app.get('/api/bugs/throw', (req, res) => {
  throw new Error('Intentional synchronous error from /api/bugs/throw');
});

// TypeError: reading a property of undefined
app.get('/api/bugs/type-error', (req, res) => {
  const user = undefined;
  res.json({ name: user.name });
});

// TypeError: calling a method on null
app.get('/api/bugs/null-method', (req, res) => {
  const value = null;
  res.json({ upper: value.toUpperCase() });
});

// Unhandled promise rejection — captured by captureUnhandledRejections
app.get('/api/bugs/rejection', (req, res) => {
  Promise.reject(new Error('Intentional unhandled promise rejection'));
  res.status(202).json({ message: 'Rejection fired in the background' });
});

// Async route error — Express 4 does not catch async throws, so this
// surfaces as an unhandled rejection and the request never completes
app.get('/api/bugs/async-throw', async (req, res) => {
  await Promise.resolve();
  throw new Error('Intentional error thrown in async route handler');
});

// Handled error — reported explicitly via rollbar.error() with request context
app.get('/api/bugs/handled', (req, res) => {
  try {
    JSON.parse('{not valid json');
  } catch (err) {
    rollbar.error(err, req);
    res.status(500).json({ error: 'Caught and reported to Rollbar', detail: err.message });
  }
});

// Warning-level item
app.get('/api/bugs/warning', (req, res) => {
  rollbar.warning('Intentional warning from /api/bugs/warning', req);
  res.json({ message: 'Warning sent to Rollbar' });
});

// Simulated failed dependency (e.g. database down)
app.get('/api/bugs/db', (req, res, next) => {
  const err = new Error('Connection refused: could not reach database at db.internal:5432');
  err.code = 'ECONNREFUSED';
  next(err);
});

// Random failure — succeeds or 500s with 50% probability
app.get('/api/bugs/random', (req, res) => {
  if (Math.random() < 0.5) {
    throw new Error('Intentional random failure (bad luck this time)');
  }
  res.json({ message: 'Got lucky, no error this time' });
});

// Slow endpoint — 15 seconds, useful for client-side timeout testing
app.get('/api/bugs/slow', (req, res) => {
  setTimeout(() => res.json({ message: 'Finally responded after 15s' }), 15000);
});

// Uncaught exception outside the request cycle — WARNING: this crashes the process
app.get('/api/bugs/crash', (req, res) => {
  res.status(202).json({ message: 'Process will crash in 1 second' });
  setTimeout(() => {
    throw new Error('Intentional uncaught exception — process is going down');
  }, 1000);
});

// Rollbar error handler must come after all routes
app.use(rollbar.errorHandler());

app.listen(PORT, () => {
  console.log(`rollbar-test-backend listening on http://localhost:${PORT}`);
});
