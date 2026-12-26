// Pages that live inside the signed-in app shell. Keep in sync with app/(app)/.
// In a file of its own: the public pages' header asks this too, and must not load the shell for it.
const APP_PREFIXES = ['/dashboard', '/ai-editor', '/projects', '/storage', '/reel-templates', '/brand', '/tools', '/connectors', '/usage', '/billing', '/account'];
export const isAppRoute = (pathname = '') => APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
