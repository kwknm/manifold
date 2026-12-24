import { z } from "zod"

/**
 * Mirrors the Auth.Api request validators so the browser rejects the same input
 * the service would (email format, username length, password length).
 */
const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .max(254, "Email must be 254 characters or fewer.")
  .pipe(z.email("Enter a valid email address."))

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required."),
})

export const registerSchema = z
  .object({
    userName: z
      .string()
      .trim()
      .min(1, "Username is required.")
      .max(12, "Username must be 12 characters or fewer."),
    email: emailSchema,
    password: z
      .string()
      .min(1, "Password is required.")
      .min(6, "Password must be at least 6 characters."),
    confirmPassword: z.string().min(1, "Confirm your password."),
  })
  .refine((values) => values.password === values.confirmPassword, {
    error: "Passwords do not match.",
    path: ["confirmPassword"],
  })

export type LoginValues = z.infer<typeof loginSchema>
export type RegisterValues = z.infer<typeof registerSchema>
