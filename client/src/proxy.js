import { NextResponse } from 'next/server';

// Send signed-out visitors to /login before rendering private pages. This only checks that a
// session cookie exists; the API server verifies it on every request, so a fake cookie gets
// you an empty page and nothing else.
export function proxy(request) {
  if (request.cookies.has('capflow_session')) return NextResponse.next();

  const login = new URL('/login', request.url);
  login.searchParams.set('next', request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/dashboard/:path*', '/ai-editor/:path*', '/projects/:path*', '/storage/:path*', '/reel-templates/:path*', '/brand/:path*', '/tools/:path*', '/connectors/:path*', '/editor/:path*', '/studio/open/:path*', '/studio/join/:path*', '/admin/:path*', '/billing/:path*', '/account/:path*', '/usage/:path*'],
};
