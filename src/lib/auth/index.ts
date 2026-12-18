import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { getDb, type Db } from '../db/client';
import * as schema from '../db/schema';
import { env, requireEnv } from '../env';
import { linkInvitesForUser } from '../invites';
import { getMailer, type Mailer } from '../mail/mailer';
import { sendOutcome, sendSignInCode } from './send-code';

export interface AuthConfig {
  /** The site's public address, e.g. https://kabooom.example. Also the base of the Google redirect address. */
  baseURL: string;
  secret: string;
  google?: { clientId: string; clientSecret: string };
}

/**
 * Builds the sign-in system on a database and a mailer.
 *
 * Two things are deliberately left off:
 * - the session cookie cache: a cached session would keep an empty display name after /welcome and loop;
 * - `advanced.backgroundTasks`: without it the library waits for the code email before answering,
 *   which serverless hosting needs.
 */
export function createAuth(deps: { db: Db; mailer: Mailer; config: AuthConfig }) {
  const { db, mailer, config } = deps;
  return betterAuth({
    baseURL: config.baseURL,
    secret: config.secret,
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    // 30 days, renewed at most once a day while in use.
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    // Signing in with Google and with an emailed code for one address reaches one account.
    account: { accountLinking: { enabled: true, trustedProviders: ['google'] } },
    rateLimit: {
      enabled: true,
      storage: 'database',
      // Counted per network address, and generous on purpose: a whole table of friends may sign in over
      // the same restaurant Wi-Fi. The library's defaults (3 per 10 seconds on sign-in paths) would stop them.
      // Guessing a code is limited separately: three tries per code, five codes an hour per address.
      customRules: {
        '/email-otp/send-verification-otp': { window: 600, max: 30 },
        '/sign-in/email-otp': { window: 60, max: 30 },
        '/sign-in/social': { window: 60, max: 30 },
      },
    },
    advanced: { ipAddress: { ipAddressHeaders: ['x-vercel-forwarded-for', 'x-forwarded-for'] } },
    // After every sign-in, attach invitations sent to the person's address. Never let it block a sign-in.
    databaseHooks: {
      session: {
        create: {
          async after(session) {
            try {
              await linkInvitesForUser(db, session.userId);
            } catch (error) {
              console.error('Linking invitations failed:', error);
            }
          },
        },
      },
    },
    // The library's own "update my profile" endpoint takes any name and picture URL unchecked. Kabooom
    // changes names only through its account action, which applies the 1–50 character rule. Server code
    // calling auth.api.updateUser is not affected: this only closes the public /api/auth/update-user.
    disabledPaths: ['/update-user'],
    socialProviders: config.google ? { google: config.google } : {},
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        allowedAttempts: 3,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== 'sign-in') return;
          const outcome = sendOutcome.getStore();
          try {
            await sendSignInCode({ db, mailer }, { email, code: otp, reservationId: outcome?.reservationId });
          } catch (error) {
            // The library logs this and still answers "success"; handle.ts turns it into a real error.
            if (outcome) outcome.failed = true;
            throw error;
          } finally {
            if (outcome) outcome.settled = true;
          }
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

function googleConfig(): AuthConfig['google'] {
  const clientId = env('GOOGLE_CLIENT_ID');
  const clientSecret = env('GOOGLE_CLIENT_SECRET');
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

/** Google sign-in is offered only when both of its settings are present. */
export function googleEnabled(): boolean {
  return googleConfig() !== undefined;
}

let shared: Auth | undefined;

/** The app's sign-in system, built on first use from the environment. */
export function getAuth(): Auth {
  shared ??= createAuth({
    db: getDb(),
    mailer: getMailer(),
    config: { baseURL: requireEnv('BETTER_AUTH_URL'), secret: requireEnv('BETTER_AUTH_SECRET'), google: googleConfig() },
  });
  return shared;
}
