/**
 * Monitoring sources per API (keyed by Api.slug).
 *
 *   status  — base URL of the provider's official status page. Must expose the
 *             Statuspage-compatible JSON API (`/api/v2/summary.json`).
 *   probe   — URL to probe directly. Defaults to Api.baseUrl when that is a real
 *             host; set here for APIs whose baseUrl is a per-customer placeholder.
 *   repo    — GitHub repo of the official SDK; its releases feed is the changelog.
 *   components — optional regex: only these status-page components count
 *             (for shared or very large status pages, e.g. Twilio/SendGrid, Cloudflare).
 *   only    — optional regex: only releases whose title matches are kept
 *             (monorepos publish many unrelated packages).
 *
 * Every status page and feed below was verified to respond with data.
 * `node monitor/cli.js sync` writes these into the Api table.
 */
export const SOURCES = {
  // Payments
  stripe:        { repo: 'stripe/stripe-node' },
  razorpay:      { repo: 'razorpay/razorpay-node' },
  paypal:        {},
  square:        { status: 'https://www.issquareup.com', repo: 'square/square-nodejs-sdk' },
  cashfree:      { repo: 'cashfree/cashfree-pg-sdk-nodejs' },
  adyen:         { repo: 'Adyen/adyen-node-api-library' },
  braintree:     { repo: 'braintree/braintree_node' },
  lemonsqueezy:  { repo: 'lmsqueezy/lemonsqueezy.js' },

  // Auth
  auth0:           { probe: 'https://login.auth0.com/', repo: 'auth0/node-auth0' },
  clerk:           { status: 'https://status.clerk.com', repo: 'clerk/javascript', only: '^@clerk/(backend|nextjs|clerk-js)@' },
  'firebase-auth': { repo: 'firebase/firebase-js-sdk', only: '^firebase@' },
  okta:            { probe: 'https://developer.okta.com/', repo: 'okta/okta-sdk-nodejs' },
  stytch:          { repo: 'stytchauth/stytch-node' },

  // Email & messaging
  sendgrid:    { status: 'https://status.sendgrid.com', components: '^(API v3|Mailsend|EMAIL ACTIVITY|TWILIO EMAIL)', repo: 'sendgrid/sendgrid-nodejs' },
  mailgun:     { status: 'https://status.mailgun.com', repo: 'mailgun/mailgun.js' },
  resend:      { status: 'https://resend-status.com', repo: 'resend/resend-node' },
  postmark:    { repo: 'ActiveCampaign/postmark.js' },
  twilio:      { status: 'https://status.twilio.com', components: '^(REST API|Programmable Messaging API|Voice REST API|PHONE NUMBERS)$', repo: 'twilio/twilio-node' },
  messagebird: { status: 'https://status.messagebird.com', repo: 'messagebird/messagebird-nodejs' },

  // AI & ML
  openai:          { status: 'https://status.openai.com', repo: 'openai/openai-node' },
  anthropic:       { status: 'https://status.anthropic.com', repo: 'anthropics/anthropic-sdk-typescript' },
  'google-gemini': { repo: 'googleapis/js-genai' },
  groq:            { status: 'https://groqstatus.com', repo: 'groq/groq-typescript' },
  huggingface:     { probe: 'https://router.huggingface.co/v1/models', repo: 'huggingface/huggingface.js', only: '^inference-' },
  replicate:       { repo: 'replicate/replicate-javascript' },
  cohere:          { status: 'https://status.cohere.com', repo: 'cohere-ai/cohere-typescript' },
  mistral:         { status: 'https://status.mistral.ai', repo: 'mistralai/client-ts' },
  elevenlabs:      { status: 'https://status.elevenlabs.io', repo: 'elevenlabs/elevenlabs-js' },
  deepgram:        { status: 'https://status.deepgram.com', repo: 'deepgram/deepgram-js-sdk' },
  'stability-ai':  { status: 'https://status.stability.ai' },
  'together-ai':   { repo: 'togethercomputer/together-typescript' },
  perplexity:      { status: 'https://status.perplexity.com' },
  assemblyai:      { status: 'https://status.assemblyai.com', repo: 'AssemblyAI/assemblyai-node-sdk' },

  // Maps
  'google-maps': { repo: 'googlemaps/google-maps-services-js' },
  mapbox:        { status: 'https://status.mapbox.com', repo: 'mapbox/mapbox-gl-js' },

  // Storage
  cloudinary:      { status: 'https://status.cloudinary.com', repo: 'cloudinary/cloudinary_npm' },
  'aws-s3':        { repo: 'aws/aws-sdk-js-v3' },
  'cloudflare-r2': { status: 'https://www.cloudflarestatus.com', components: '^R2$', probe: 'https://api.cloudflare.com/client/v4', repo: 'cloudflare/workers-sdk', only: '^wrangler@' },
  uploadthing:     { repo: 'pingdotgg/uploadthing', only: '^uploadthing@' },

  // Databases
  supabase:            { status: 'https://status.supabase.com', probe: 'https://api.supabase.com/', repo: 'supabase/supabase-js' },
  neon:                { repo: 'neondatabase/serverless' },
  planetscale:         { status: 'https://www.planetscalestatus.com', repo: 'planetscale/database-js' },
  turso:               { repo: 'tursodatabase/libsql-client-ts' },
  'firebase-realtime': { probe: 'https://firebase.googleapis.com/', repo: 'firebase/firebase-js-sdk', only: '^firebase@' },
  upstash:             { status: 'https://status.upstash.com', probe: 'https://api.upstash.com/', repo: 'upstash/redis-js', only: '^v?\\d' },

  // Search
  algolia:     { probe: 'https://status.algolia.com/', repo: 'algolia/algoliasearch-client-javascript' },
  meilisearch: { probe: 'https://cloud.meilisearch.com/', repo: 'meilisearch/meilisearch', only: '^v\\d' },
  typesense:   { probe: 'https://cloud.typesense.org/', repo: 'typesense/typesense' },

  // Analytics
  mixpanel:  { status: 'https://www.mixpanelstatus.com', repo: 'mixpanel/mixpanel-node' },
  amplitude: { repo: 'amplitude/Amplitude-TypeScript', only: '^@amplitude/analytics-browser@' },
  posthog:   { repo: 'PostHog/posthog-js', only: '^posthog-js@' },
  plausible: { repo: 'plausible/analytics' },

  // Dev tools
  'github-api': { status: 'https://www.githubstatus.com', repo: 'octokit/rest.js' },
  'gitlab-api': {},
  vercel:       { status: 'https://www.vercel-status.com', repo: 'vercel/vercel', only: '^vercel@' },
  netlify:      { status: 'https://www.netlifystatus.com', repo: 'netlify/cli' },
  sentry:       { status: 'https://status.sentry.io', repo: 'getsentry/sentry-javascript' },
  railway:      { repo: 'railwayapp/cli' },
  render:       { status: 'https://status.render.com', repo: 'render-oss/cli' },
  'linear-api': { status: 'https://linearstatus.com', repo: 'linear/linear', only: '^@linear/sdk@' },
  'notion-api': { status: 'https://www.notion-status.com', repo: 'makenotion/notion-sdk-js' },
  doppler:      { status: 'https://www.dopplerstatus.com', repo: 'DopplerHQ/cli' },

  // Social
  'discord-api':   { status: 'https://discordstatus.com', repo: 'discordjs/discord.js', only: '^\\d|^discord\\.js@' },
  'slack-api':     { repo: 'slackapi/node-slack-sdk', only: '^@slack/web-api@' },
  'telegram-bot':  { probe: 'https://api.telegram.org/', repo: 'telegraf/telegraf' },
  'twitter-api':   {},
  'instagram-api': { repo: 'facebook/facebook-nodejs-business-sdk' },
  'youtube-api':   { repo: 'googleapis/google-api-nodejs-client', only: '^youtube' },
  'linkedin-api':  {},

  // Finance
  plaid:         { status: 'https://status.plaid.com', repo: 'plaid/plaid-node' },
  coingecko:     { repo: 'coingecko/coingecko-typescript' },
  'binance-api': {},

  // CMS
  contentful: { status: 'https://www.contentfulstatus.com', repo: 'contentful/contentful.js' },
  sanity:     { status: 'https://www.sanity-status.com', probe: 'https://api.sanity.io/', repo: 'sanity-io/sanity' },
  strapi:     { probe: 'https://cloud.strapi.io/', repo: 'strapi/strapi' },

  // Media
  mux:           { status: 'https://status.mux.com', repo: 'muxinc/mux-node-sdk' },
  agora:         {},
  'stream-chat': { status: 'https://status.getstream.io', repo: 'GetStream/stream-chat-js' },

  // Observability
  datadog:     { repo: 'DataDog/datadog-api-client-typescript' },
  newrelic:    { status: 'https://status.newrelic.com', repo: 'newrelic/node-newrelic' },
  betterstack: {},

  // Weather & geo
  openweathermap: {},
  ipinfo:         { repo: 'ipinfo/node' },
  maxmind:        { repo: 'maxmind/GeoIP2-node' },

  // Translation
  deepl:              { repo: 'DeepLcom/deepl-node' },
  'google-translate': {},

  // E-commerce
  shopify:     { status: 'https://www.shopifystatus.com', repo: 'Shopify/shopify-app-js', only: '^@shopify/shopify-api@' },
  woocommerce: {},
}

/** Probe URL for an API: explicit override, else baseUrl if it is a real host. */
export function probeUrlFor(api) {
  if (api.healthCheckUrl) return api.healthCheckUrl
  const base = api.baseUrl || ''
  if (!base || /YOUR_|<|>/i.test(base)) return null
  return base
}

export function feedsFor(slug) {
  const s = SOURCES[slug]
  return s?.repo ? [`https://github.com/${s.repo}/releases.atom`] : []
}
