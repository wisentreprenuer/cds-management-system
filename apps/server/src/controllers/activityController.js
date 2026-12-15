import { supabase } from '../config/supabase.js';
import { recordActivityEvent } from '../services/platformAnalyticsService.js';

// Client-recordable events only. Server-internal events (invalid format,
// rate-limited, AI calls, HTTP errors) are recorded by server code directly.
const PUBLIC_EVENT_TYPES = new Set(['lookup_page_view']);
const AUTH_EVENT_TYPES = new Set(['user_login']);

// Optional auth: page views may be anonymous; logins must carry a valid user.
async function resolveOptionalUser(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  try {
    const { data, error } = await supabase.auth.getUser(authHeader.split(' ')[1]);
    return error ? null : data?.user ?? null;
  } catch {
    return null;
  }
}

export async function recordActivityController(req, res, next) {
  try {
    const { eventType, source } = req.body || {};
    const isPublic = PUBLIC_EVENT_TYPES.has(eventType);
    const isAuthOnly = AUTH_EVENT_TYPES.has(eventType);

    if (!isPublic && !isAuthOnly) {
      return res.status(400).json({
        status: 'error',
        message: 'Unsupported activity event type.',
      });
    }

    const user = await resolveOptionalUser(req);
    if (isAuthOnly && !user) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required for this event.',
      });
    }

    await recordActivityEvent({
      eventType,
      actorId: user?.id ?? null,
      success: true,
      metadata: {
        source: typeof source === 'string' ? source.slice(0, 40) : null,
      },
    });

    return res.status(202).json({ status: 'success', message: 'Activity recorded.' });
  } catch (error) {
    next(error);
  }
}
