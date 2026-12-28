import express from 'express';
import { AppError } from './errors.js';
import { parseControls } from './validation.js';

export function createApp(cardService) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  // Stand-in for real authentication: assumes a trusted gateway sets this header.
  app.use((req, res, next) => {
    req.customerId = req.get('X-Customer-Id');
    if (!req.customerId) throw new AppError(401, 'NOT_AUTHENTICATED', 'Please sign in.');
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/cards/:cardId', async (req, res) => {
    res.json(await cardService.getCard(req.customerId, req.params.cardId));
  });

  app.post('/cards/:cardId/lock', async (req, res) => {
    sendChange(res, await cardService.lock(req.customerId, req.params.cardId));
  });

  app.post('/cards/:cardId/unlock', async (req, res) => {
    sendChange(res, await cardService.unlock(req.customerId, req.params.cardId));
  });

  app.put('/cards/:cardId/controls', async (req, res) => {
    const controls = parseControls(req.body);
    sendChange(res, await cardService.updateControls(req.customerId, req.params.cardId, controls));
  });

  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });

  // Express recognises an error handler by its four arguments.
  app.use((error, req, res, next) => {
    if (error instanceof AppError) {
      return sendError(res, error.httpStatus, error.code, error.message);
    }
    if (error.status >= 400 && error.status < 500) {
      return sendError(res, error.status, 'INVALID_REQUEST', 'The request could not be read.');
    }
    console.error('Unexpected error:', error);
    sendError(res, 500, 'INTERNAL_ERROR', 'Something went wrong. Please check your card status.');
  });

  return app;
}

// 202 = accepted but not in effect yet. 200 = already in effect.
function sendChange(res, change) {
  res.status(change.state === 'APPLIED' ? 200 : 202).json(change);
}

function sendError(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}
