import { NextResponse } from 'next/server';
import { getUserFromRequest, SESSION_COOKIE } from './lib/auth';

const roleDestinations = {
  ADMIN: '/dashboard/admin',
  EMPLOYEE: '/dashboard/employee',
  CLIENT: '/dashboard/client',
};

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const user = token ? await getUserFromRequest(request) : null;
  const destination = roleDestinations[String(user?.role || '').toUpperCase()];
  const isLoginPage = pathname === '/login' || pathname === '/login/';
  const isHomePage = pathname === '/' || pathname === '/home';
  const isDashboard = pathname === '/dashboard' || pathname.startsWith('/dashboard/');

  if ((isLoginPage || isHomePage) && destination) {
    return NextResponse.redirect(new URL(destination, request.url));
  }

  if (isDashboard) {
    if (!user || !destination) {
      const response = NextResponse.redirect(new URL('/login', request.url));
      response.cookies.delete(SESSION_COOKIE);
      return response;
    }

    if (pathname === '/dashboard' || pathname === '/dashboard/') {
      return NextResponse.redirect(new URL(destination, request.url));
    }

    if (pathname !== destination && !pathname.startsWith(`${destination}/`)) {
      return NextResponse.redirect(new URL(destination, request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/home', '/login', '/dashboard/:path*'],
};