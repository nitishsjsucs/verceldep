import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import type { BetterAuthOptions } from "better-auth"
import { prisma } from "./prisma"
import { Resend } from "resend"
import { EmailTemplate } from "@daveyplate/better-auth-ui/server"
import { Email } from "./verification-email"


const resend = new Resend(process.env.RESEND_API_KEY)

const authOptions: BetterAuthOptions = {
  baseURL: process.env.BETTER_AUTH_URL!,
  emailAndPassword: {
    enabled: true,
  }, 
  emailVerification: {
    sendVerificationEmail: async(data, request) => {
      const { user, url, token } = data
      await resend.emails.send({
        from: "hello@nextgenfi.ai",
        to: user.email,
        subject: "Verify your email address",
        react: EmailTemplate({
          action: "Verify Email",
          content: (Email({ username: user.name })),
          heading: "Verify Email",
          siteName: "Nextgenfi | ",
          baseUrl: "https://nextgenfi.ai",
          url

        })
      })
    },
    autoSignInAfterVerification: true,
    sendOnSignUp: true,
  },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string, 
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string, 
    }, 
  }, 
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // 1 day
  },
  user: {
    additionalFields: {
      phoneNumber: {
        type: "string",
        required: true,
        input: true,
        returned: true,
      },
      dateOfBirth: {
        type: "string",
        required: true,
        input: true,
        returned: true,
      },
      ssn: {
        type: "string",
        required: true,
        input: true,
        returned: true,
      },
    },
  },
}

export const auth = betterAuth(authOptions)