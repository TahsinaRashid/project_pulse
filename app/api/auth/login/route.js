const { connect } = require('../../../../lib/db');
const User = require('../../../../models/User');
const { verifyPassword, signToken, jsonResponse, sessionCookie } = require('../../../../lib/auth');
const { isLoginRateLimited, recordFailedLogin, getClientIp } = require('../../../../lib/loginRateLimit');
const { z } = require('zod');

const bodySchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
}).strip();

const invalidCredentials = () => jsonResponse({ message: 'Invalid email or password' }, 401);

export async function POST(req) {
  const ip = getClientIp(req);
  let json;
  try {
    json = await req.json();
  } catch {
    try {
      if (!(await isLoginRateLimited('', ip))) await recordFailedLogin('', ip);
    } catch (error) {
      console.error('[auth/login] Rate limit check failed', error?.code || error?.name || 'Unknown error');
      return jsonResponse({ message: 'Unable to sign in right now. Please try again.' }, 500);
    }
    return invalidCredentials();
  }

  const email = typeof json?.email === 'string' ? json.email.trim().toLowerCase() : '';
  try {
    if (await isLoginRateLimited(email, ip)) return invalidCredentials();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      await recordFailedLogin(email, ip);
      return invalidCredentials();
    }

    const { password } = parsed.data;
    await connect();
    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).lean();
    const ok = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !ok) {
      await recordFailedLogin(normalizedEmail, ip);
      return invalidCredentials();
    }

    const token = signToken({ userId: user._id.toString(), role: user.role });
    return jsonResponse(
      { user: { id: user._id.toString(), name: user.name, email: user.email, role: user.role } },
      200,
      { 'Set-Cookie': sessionCookie(token), 'Cache-Control': 'no-store' }
    );
  } catch (err) {
    console.error('[auth/login] Authentication request failed', err?.code || err?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to sign in right now. Please try again.' }, 500);
  }
}
