import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const SESSION_COOKIE_NAME = 'mizan_sid';

export interface ApiSecurityContext {
  issueSession: (req: Request, res: Response) => void;
  requireSessionAndOrigin: (req: Request, res: Response, next: NextFunction) => void;
  requireSameOriginIfPresent: (req: Request, res: Response, next: NextFunction) => void;
  getSessionPartitionKey: (req: Request) => string;
  createRateLimiter: (opts: { windowMs: number; maxRequests: number; bucketName: string }) => (
    req: Request,
    res: Response,
    next: NextFunction
  ) => void;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function extractRequestHost(req: Request): string {
  const forwarded = req.headers['x-forwarded-host'];
  const raw =
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req.headers.host ||
    '';
  return raw.toLowerCase();
}

function isOriginAllowed(req: Request): boolean {
  const reqHost = extractRequestHost(req);
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
  const secFetchSite =
    typeof req.headers['sec-fetch-site'] === 'string'
      ? req.headers['sec-fetch-site'].toLowerCase()
      : '';

  if (secFetchSite === 'cross-site') {
    return false;
  }

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!reqHost) return false;
      if (originHost === reqHost) return true;
      // Allow loopback localhost vs 127.0.0.1 equivalence on identical port
      const norm = (h: string) => h.replace(/^127\.0\.0\.1(?=:|$)/, 'localhost');
      return norm(originHost) === norm(reqHost);
    } catch {
      return false;
    }
  }

  if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      if (!reqHost) return false;
      const norm = (h: string) => h.replace(/^127\.0\.0\.1(?=:|$)/, 'localhost');
      return norm(refHost) === norm(reqHost);
    } catch {
      return false;
    }
  }

  return true;
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createApiSecurityGuards(options?: {
  sessionSecret?: Buffer;
  apiBearerToken?: string;
}): ApiSecurityContext {
  const secret =
    options?.sessionSecret ??
    (process.env.MIZAN_SESSION_SECRET
      ? crypto.createHash('sha256').update(process.env.MIZAN_SESSION_SECRET, 'utf8').digest()
      : crypto.randomBytes(32));

  const signSid = (sid: string): string =>
    crypto.createHmac('sha256', secret).update(sid, 'utf8').digest('hex');

  const issueSession = (req: Request, res: Response): void => {
    if (!isOriginAllowed(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin session request rejected.' });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    let sid = cookies[SESSION_COOKIE_NAME];
    if (!sid || !/^[a-f0-9]{32}$/.test(sid)) {
      sid = crypto.randomBytes(16).toString('hex');
      const isHttps =
        req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https';
      res.cookie(SESSION_COOKIE_NAME, sid, {
        httpOnly: true,
        sameSite: isHttps ? 'none' : 'lax',
        secure: isHttps,
        ...(isHttps ? { partitioned: true } : {}),
        path: '/',
        maxAge: 24 * 60 * 60 * 1000,
      });
    }
    const token = signSid(sid);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, token });
  };

  const requireSameOriginIfPresent = (req: Request, res: Response, next: NextFunction): void => {
    if (!isOriginAllowed(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request forbidden.' });
      return;
    }
    next();
  };

  const requireSessionAndOrigin = (req: Request, res: Response, next: NextFunction): void => {
    if (!isOriginAllowed(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin API request forbidden.' });
      return;
    }

    const configuredBearer = options?.apiBearerToken ?? process.env.MIZAN_API_TOKEN;
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (configuredBearer && authHeader.startsWith('Bearer ')) {
      const provided = authHeader.slice('Bearer '.length).trim();
      if (provided && constantTimeEqual(provided, configuredBearer)) {
        next();
        return;
      }
    }

    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies[SESSION_COOKIE_NAME];
    const headerToken =
      typeof req.headers['x-mizan-token'] === 'string' ? req.headers['x-mizan-token'].trim() : '';

    if (!sid || !/^[a-f0-9]{32}$/.test(sid) || !headerToken) {
      res.status(401).json({
        ok: false,
        error: 'Authentication required: valid same-origin session token missing.',
      });
      return;
    }

    const expected = signSid(sid);
    if (!constantTimeEqual(headerToken, expected)) {
      res.status(403).json({
        ok: false,
        error: 'Invalid or expired session token.',
      });
      return;
    }

    next();
  };

  const getSessionPartitionKey = (req: Request): string => {
    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies[SESSION_COOKIE_NAME];
    const identity = sid && /^[a-f0-9]{32}$/.test(sid) ? `sid:${sid}` : 'bearer:default';
    return crypto
      .createHmac('sha256', secret)
      .update(identity, 'utf8')
      .digest('hex')
      .slice(0, 32);
  };

  const createRateLimiter = (opts: {
    windowMs: number;
    maxRequests: number;
    bucketName: string;
  }) => {
    const hits = new Map<string, number[]>();
    return (req: Request, res: Response, next: NextFunction): void => {
      const now = Date.now();
      const cutoff = now - opts.windowMs;
      const clientKey = `${opts.bucketName}:${req.ip || req.socket.remoteAddress || 'unknown'}`;
      const prev = hits.get(clientKey) ?? [];
      const active = prev.filter((ts) => ts > cutoff);
      if (active.length >= opts.maxRequests) {
        hits.set(clientKey, active);
        res.status(429).json({
          ok: false,
          error: `Rate limit exceeded for ${opts.bucketName}. Try again shortly.`,
        });
        return;
      }
      active.push(now);
      hits.set(clientKey, active);
      if (hits.size > 4096) {
        // Bounded cleanup
        for (const [k, arr] of hits.entries()) {
          if (arr.every((ts) => ts <= cutoff)) hits.delete(k);
        }
      }
      next();
    };
  };

  return {
    issueSession,
    requireSessionAndOrigin,
    requireSameOriginIfPresent,
    getSessionPartitionKey,
    createRateLimiter,
  };
}
