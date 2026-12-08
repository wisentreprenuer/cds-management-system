import { supabase } from '../config/supabase.js';

const TOKEN_CACHE_TTL_MS = 60 * 1000;
const MAX_TOKEN_CACHE_SIZE = 500;
const tokenUserCache = new Map();

function getJwtExpiryMs(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export async function authenticateUser(req, res, next) {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required.',
      });
    }

    const token = authHeader.split(' ')[1];
    const now = Date.now();
    const cached = tokenUserCache.get(token);

    if (cached && cached.expiresAt > now) {
      req.user = cached.user;
      return next();
    }
    if (cached) {
      tokenUserCache.delete(token);
    }

    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims(token);

    let user = null;
    if (!claimsError && claimsData?.claims?.sub) {
      const claims = claimsData.claims;
      user = {
        id: claims.sub,
        email: claims.email ?? null,
        user_metadata: claims.user_metadata ?? {},
        app_metadata: claims.app_metadata ?? {},
        role: claims.role ?? 'authenticated',
      };
    } else {
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) {
        return res.status(401).json({
          status: 'error',
          message: 'Invalid or expired authentication token.',
        });
      }
      user = data.user;
    }

    const jwtExpMs = getJwtExpiryMs(token);
    const cacheUntil = jwtExpMs
      ? Math.min(now + TOKEN_CACHE_TTL_MS, jwtExpMs)
      : now + TOKEN_CACHE_TTL_MS;

    if (cacheUntil > now) {
      if (tokenUserCache.size >= MAX_TOKEN_CACHE_SIZE) {
        const firstKey = tokenUserCache.keys().next().value;
        if (firstKey) tokenUserCache.delete(firstKey);
      }
      tokenUserCache.set(token, { user, expiresAt: cacheUntil });
    }

    req.user = user;

    next();
  } catch (error) {
    console.error('Authentication error:', error);

    return res.status(500).json({
      status: 'error',
      message: 'Authentication failed.',
    });
  }
}
