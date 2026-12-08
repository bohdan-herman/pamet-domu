import { z } from "zod";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/server/auth/better-auth";

export const Email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const token = z.string().max(2048).optional();

export const SignUpInput = z.object({
  name: z.string().trim().min(1).max(80),
  email: Email,
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
  turnstileToken: token,
});

export const SignInInput = z.object({
  email: Email,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  turnstileToken: token,
});
