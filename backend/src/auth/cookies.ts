import { CookieOptions, Response } from 'express';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
/** The server-side session enforces the real 30-minute idle limit (ACC-06). */
const REFRESH_COOKIE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const baseOptions: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
};
/**
 * Path `/` so the Next.js frontend's server-rendered pages receive it too
 * (they forward it to the API). The API still authorizes every request.
 */
const accessOptions: CookieOptions = { ...baseOptions, path: '/' };
/** Where the access cookie used to live, cleared on logout for old sessions. */
const legacyAccessOptions: CookieOptions = { ...baseOptions, path: '/api' };
/** Sent only to auth routes, so normal requests never carry the refresh token. */
const refreshOptions: CookieOptions = { ...baseOptions, path: '/api/auth' };

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
): void {
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...accessOptions,
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...refreshOptions,
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, accessOptions);
  res.clearCookie(ACCESS_COOKIE, legacyAccessOptions);
  res.clearCookie(REFRESH_COOKIE, refreshOptions);
}
