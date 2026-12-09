import 'dotenv/config';
import { z } from 'zod';

/**
 * Blank means "not set".
 *
 * `KEY=` in a .env is an empty string, not an absent variable, so a blanked-out
 * option used to fail validation and stop the server booting — the exact opposite
 * of what emptying a field intends. Stripping blanks once, up front, keeps every
 * optional field consistent instead of each one needing its own guard.
 */
const withoutBlanks = (source) =>
  Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  FRONTEND_URL: z.string().url(),
  GITHUB_CLIENT_ID: z.string().min(1),
  GITHUB_CLIENT_SECRET: z.string().min(1),
  GITHUB_CALLBACK_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 chars'),
  TOKEN_ENCRYPTION_KEY: z.string().min(1, 'TOKEN_ENCRYPTION_KEY is required'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  // How many reverse proxies sit in front of us, or an Express `trust proxy`
  // expression ('1', 'loopback', '10.0.0.0/8', 'true').
  //
  // Optional, and OFF by default, because the default deployment exposes this
  // process directly: trusting X-Forwarded-For with nothing in front lets any
  // client spoof its own IP and so sidestep the auth rate limiter entirely.
  // Set it to the number of hops ONLY when something you control terminates
  // the request first -- the nginx in the frontend container sets it to '1'.
  // Leaving it unset behind a proxy is the opposite failure: express-rate-limit
  // then keys every user on the proxy's single IP, so one shared 120/15min
  // bucket serves everybody.
  TRUST_PROXY: z.string().min(1).optional(),
  // Vercel integration — optional: without it the OAuth "Connect Vercel"
  // button is disabled and users connect by pasting a personal token instead.
  VERCEL_CLIENT_ID: z.string().min(1).optional(),
  VERCEL_CLIENT_SECRET: z.string().min(1).optional(),
  VERCEL_INTEGRATION_SLUG: z.string().min(1).optional(),
  VERCEL_REDIRECT_URI: z.string().url().optional(),
  // Microsoft Azure OAuth 2.0 integration — optional: without it, connecting
  // Azure via OAuth returns 501 AZURE_OAUTH_NOT_CONFIGURED.
  AZURE_CLIENT_ID: z.string().min(1).optional(),
  AZURE_CLIENT_SECRET: z.string().min(1).optional(),
  AZURE_REDIRECT_URI: z.string().url().optional(),
  AZURE_TENANT_ID: z.string().min(1).default('common'),
  // Container Management Service — the target for `backend` services. Optional
  // so the control plane still boots without it; a backend deploy then fails
  // with 501 CONTAINER_TARGET_NOT_CONFIGURED instead of at startup.
  CMS_BASE_URL: z.string().url().optional(),
  CMS_INTERNAL_KEY: z.string().min(16).optional(),
  // Shared secret for inbound service-to-service calls (the deployment status
  // webhook). Defaults to CMS_INTERNAL_KEY so one value configures both legs.
  INTERNAL_API_KEY: z.string().min(16).optional(),

  // --- Agent harness (LangGraph) -------------------------------------------
  // Azure OpenAI, not plain OpenAI: the model is chosen by DEPLOYMENT name
  // rather than a model id, so there is no AGENT_MODEL. All optional: without
  // them the /agent routes answer 501 rather than the control plane refusing to
  // boot over a feature nobody is using yet.
  AZURE_OPENAI_ENDPOINT: z.string().url().optional(),
  AZURE_OPENAI_API_KEY: z.string().optional(),
  // The DEPLOYMENT you created in the Azure resource (often the model name, but
  // not necessarily — renaming a deployment is a normal Azure operation).
  AZURE_OPENAI_DEPLOYMENT: z.string().optional(),
  AZURE_OPENAI_API_VERSION: z.string().default('2024-10-21'),
  // Some OpenAI-compatible front-ends attach `reasoning_effort` to every request,
  // which makes tool calling fail on non-reasoning models with
  // "Function tools with reasoning_effort are not supported". Setting this to
  // 'none' overrides that and is the fix in that case.
  AZURE_OPENAI_REASONING_EFFORT: z.enum(['none', 'minimal', 'low', 'medium', 'high']).optional(),
  // Left UNSET, no `temperature` is sent at all — which is what a reasoning
  // deployment requires: it answers
  //   400 Unsupported parameter: 'temperature' is not supported with this model.
  // Set it (0 for a deterministic agent) only on a deployment that accepts it.
  AZURE_OPENAI_TEMPERATURE: z.coerce.number().min(0).max(2).optional(),
  // 'true' switches the client to /v1/responses instead of /v1/chat/completions.
  // Needed for endpoints that only support tools on the Responses API.
  AZURE_OPENAI_USE_RESPONSES_API: z.enum(['true', 'false']).optional(),
  // Alternative to the key: a bearer token for Entra ID / managed identity.
  // Static tokens expire in about an hour, so this is for short-lived runs and
  // CI; production should use the key or a real token provider.
  AZURE_OPENAI_AD_TOKEN: z.string().optional(),
  // Streamable-HTTP MCP endpoint. When unset, the harness spawns the local
  // `mcp_server` over stdio with a short-lived token, which is what makes the
  // harness work in development without deploying a second transport.
  MCP_URL: z.string().url().optional(),
});

export const env = envSchema.parse(withoutBlanks(process.env));
export const isProd = env.NODE_ENV === 'production';

export const vercelOAuthConfigured = Boolean(
  env.VERCEL_CLIENT_ID && env.VERCEL_CLIENT_SECRET && env.VERCEL_INTEGRATION_SLUG && env.VERCEL_REDIRECT_URI
);

export const azureOAuthConfigured = Boolean(
  env.AZURE_CLIENT_ID && env.AZURE_CLIENT_SECRET && env.AZURE_REDIRECT_URI
);

// One secret can serve both directions of the control-plane <-> CMS link.
export const internalApiKey = env.INTERNAL_API_KEY ?? env.CMS_INTERNAL_KEY ?? null;

export const agentConfigured = Boolean(
  env.AZURE_OPENAI_ENDPOINT
  && env.AZURE_OPENAI_DEPLOYMENT
  && (env.AZURE_OPENAI_API_KEY || env.AZURE_OPENAI_AD_TOKEN),
);
