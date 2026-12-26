const { connect } = require('../../../../lib/db');
const { hashPassword, jsonResponse } = require('../../../../lib/auth');
const User = require('../../../../models/User');
const { z } = require('zod');

const bodySchema = z.object({
  name: z.string().trim().min(1, 'Name is required.'),
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
}).strip();

export async function POST(req) {
  let json;
  try {
    json = await req.json();
  } catch {
    return jsonResponse({ message: 'Please provide valid signup details.' }, 400);
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    const issueMessage = parsed.error.issues[0]?.message || 'Please provide valid signup details.';
    return jsonResponse({ message: issueMessage }, 400);
  }

  try {
    await connect();
    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const existingUsers = await User.find().select('email').lean();
    if (existingUsers.some((user) => String(user.email || '').trim().toLowerCase() === normalizedEmail)) {
      return jsonResponse({ message: 'An account with this email already exists.' }, 409);
    }

    const user = await User.create({
      name: parsed.data.name,
      email: normalizedEmail,
      passwordHash: await hashPassword(parsed.data.password),
      role: 'Client',
    });

    return jsonResponse(
      {
        message: 'Account created successfully. Please log in.',
        user: { id: user._id.toString(), name: user.name, email: user.email, role: user.role },
      },
      201
    );
  } catch (error) {
    console.error('[auth/signup] Signup failed', error?.code || error?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to create the account right now. Please try again.' }, 500);
  }
}
