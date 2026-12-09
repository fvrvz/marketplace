import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { HonoEnv } from './types';
import { publicRoutes } from './routes/public.routes';
import { analyticsRoutes } from './routes/analytics.routes';
import { adminRoutes } from './routes/admin.routes';
import { webhookRoutes } from './routes/webhook.routes';

const app = new Hono<HonoEnv>();

app.use('/api/*', async (c, next) => {
  const allowed = c.env.ALLOWED_ORIGINS.split(',').map((item) => item.trim());
  const middleware = cors({
    origin: (origin) => (allowed.includes(origin) ? origin : (allowed[0] ?? '*')),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'Cf-Access-Jwt-Assertion', 'X-Cf-Access-Jwt'],
    credentials: true,
  });
  return middleware(c, next);
});

app.route('/api', publicRoutes);
app.route('/api/analytics', analyticsRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/webhooks', webhookRoutes);

app.notFound((c) => c.json({ error: 'Not found' }, 404));

app.onError((err, c) => {
  console.error('Worker error:', err);
  return c.json({ error: err.message || 'Unexpected server error' }, 500);
});

export default app;
