import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import type { FastifyError, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { passwordMaxLength, passwordMinLength, usernamePattern } from '../shared/credentials.ts';
import type { Credentials, PublicUser } from '../shared/credentials.ts';
import { dummyHash, hashPassword, verifyPassword } from './passwords.ts';

const sessionAge = 30 * 24 * 60 * 60;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const credentialSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['username', 'password'],
  properties: {
    username: { type: 'string', pattern: usernamePattern },
    password: { type: 'string', minLength: passwordMinLength, maxLength: passwordMaxLength },
  },
};

export async function createApp(db: Pool, origin: string, trustProxy = false) {
  const secure = new URL(origin).protocol === 'https:';
  const cookieName = secure ? '__Host-socset_session' : 'socset_session';
  const cookieOptions = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };
  const app = fastify({
    logger: true,
    bodyLimit: 4_096,
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
    trustProxy: trustProxy ? (_address, hop) => hop === 0 : false,
  });

  await app.register(cookie);

  await app.register(async function auth(api) {
    await api.register(rateLimit, {
      global: false,
      errorResponseBuilder: () => ({ statusCode: 429, code: 'RATE_LIMITED' }),
    });

    api.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'POST') return;
      if (request.headers.origin && request.headers.origin !== origin) {
        return reply.code(403).send({ code: 'REQUEST_FAILED' });
      }
      if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return reply.code(415).send({ code: 'INVALID_INPUT' });
      }
    });

    api.setErrorHandler((error, request, reply) => {
      const status = (error as FastifyError).statusCode ?? 500;
      if (status >= 500) request.log.error(error);
      const code = status === 429 ? 'RATE_LIMITED' : status < 500 ? 'INVALID_INPUT' : 'REQUEST_FAILED';
      return reply.code(status).send({ code });
    });

    function sendSession(reply: FastifyReply, user: PublicUser, token: string, status = 200) {
      return reply
        .setCookie(cookieName, token, { ...cookieOptions, maxAge: sessionAge })
        .code(status)
        .send({ user });
    }

    api.post<{ Body: Credentials }>('/register', {
      schema: { body: credentialSchema },
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    }, async (request, reply) => {
      const username = request.body.username.toLowerCase();
      const passwordHash = await hashPassword(request.body.password);
      const token = randomBytes(32).toString('base64url');

      // One statement makes creating the account and issuing its first session atomic.
      const { rows } = await db.query<PublicUser>(
        `WITH new_user AS (
           INSERT INTO users (id, username, password_hash) VALUES ($1, $2, $3)
           ON CONFLICT (username) DO NOTHING RETURNING id, username
         ), new_session AS (
           INSERT INTO sessions (token_hash, user_id, expires_at)
           SELECT $4, id, now() + $5 * interval '1 second' FROM new_user RETURNING user_id
         )
         SELECT id, username FROM new_user JOIN new_session ON user_id = id`,
        [randomUUID(), username, passwordHash, tokenHash(token), sessionAge],
      );

      if (!rows.length) return reply.code(409).send({ code: 'USERNAME_TAKEN' });
      return sendSession(reply, rows[0], token, 201);
    });

    api.post<{ Body: Credentials }>('/login', {
      schema: { body: credentialSchema },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    }, async (request, reply) => {
      const { rows: [user] } = await db.query<PublicUser & { password_hash: string }>(
        'SELECT id, username, password_hash FROM users WHERE username = $1',
        [request.body.username.toLowerCase()],
      );
      const valid = await verifyPassword(request.body.password, user?.password_hash ?? dummyHash);
      if (!user || !valid) return reply.code(401).send({ code: 'INVALID_CREDENTIALS' });

      const token = randomBytes(32).toString('base64url');
      await db.query(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 second')",
        [tokenHash(token), user.id, sessionAge],
      );
      return sendSession(reply, { id: user.id, username: user.username }, token);
    });

    api.get('/me', async (request, reply) => {
      const token = request.cookies[cookieName];
      if (!token || !tokenPattern.test(token)) return reply.code(401).send({ user: null });

      const { rows } = await db.query<PublicUser>(
        `SELECT users.id, users.username FROM sessions JOIN users ON users.id = sessions.user_id
         WHERE token_hash = $1 AND expires_at > now()`,
        [tokenHash(token)],
      );
      if (!rows.length) return reply.code(401).send({ user: null });
      return { user: rows[0] };
    });

    api.post('/logout', async (request, reply) => {
      const token = request.cookies[cookieName];
      if (token && tokenPattern.test(token)) {
        await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
      }
      return reply.clearCookie(cookieName, cookieOptions).code(204).send();
    });
  }, { prefix: '/api/auth' });

  return app;
}
