import { z } from 'zod';

const registrationMessage = 'Enter a name and a valid email address.';
const passwordMessage = 'Password must be 8 to 128 characters.';
const loginMessage = 'Enter an email and password.';
const profileMessage = 'Send only a name between 1 and 100 characters.';

function text(message: string) {
  return z.string({ required_error: message, invalid_type_error: message });
}

function name(message: string) {
  return text(message).trim().min(1, message).max(100, message);
}

const registerSchema = z.object({
  name: name(registrationMessage),
  email: text(registrationMessage).trim().toLowerCase().max(254, registrationMessage)
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, registrationMessage),
  password: text(passwordMessage).min(8, passwordMessage).max(128, passwordMessage)
}, { invalid_type_error: registrationMessage });

const loginSchema = z.object({
  email: text(loginMessage).trim().toLowerCase().min(1, loginMessage),
  password: text(loginMessage).max(128, loginMessage)
}, { invalid_type_error: loginMessage });

const updateProfileSchema = z.object({
  name: name(profileMessage)
}, { invalid_type_error: profileMessage }).strict(profileMessage);

export { registerSchema, loginSchema, updateProfileSchema };

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProfileInput = z.infer<typeof updateProfileSchema>;
