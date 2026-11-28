export const BUSY_MESSAGE =
  "Our servers are busy right now and couldn't finish this video. Please try again in a moment.";

// Raw technical errors (from older jobs, or a request that never reached the server) get the busy message
const TECHNICAL_ERROR =
  /traceback|exception|errno|exit code|ffmpeg|ffprobe|cuda|mongo|prisma|econn|fetch|network|timeout|status code|\bat \w+\.|\w+Error\b/i;

/** A message safe to show users: the worker's explanation, or a plain "servers are busy" fallback. */
export function friendlyError(error) {
  if (!error || TECHNICAL_ERROR.test(error)) return BUSY_MESSAGE;
  return error;
}
