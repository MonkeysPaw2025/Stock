# Stock AI server

A small Node server (Hono) that sits between the Stock app and the model provider. The app never
holds model credentials: it talks to this server, and this server talks to Claude through the
Anthropic SDK.

It serves exactly the routes in `src/shared/api.ts` (`API_ROUTES`) and validates every request and
every response with the zod schemas in that file.

| Route                       | What it does                                                    | Needs AI |
| --------------------------- | --------------------------------------------------------------- | -------- |
| `GET /health`               | Liveness, and whether AI is configured                          | no       |
| `POST /v1/garments/analyze` | Detect and describe the garments in a photo                     | yes      |
| `POST /v1/images/cutout`    | Remove a plain background from a garment photo (sharp only)     | no       |
| `POST /v1/outfits/generate` | Build outfits from the wardrobe for an occasion and weather     | yes      |
| `POST /v1/outfits/check`    | Review the outfit in a photo                                    | yes      |
| `POST /v1/outfits/battle`   | Compare the outfits in two photos                               | yes      |
| `POST /v1/color/analyze`    | Seasonal colour analysis from a photo                           | yes      |
| `POST /v1/shop/advise`      | Judge a candidate purchase against the wardrobe                 | yes      |
| `POST /v1/stylist/chat`     | Stylist chat, as JSON or as an event stream with `stream: true` | yes      |

Without model credentials the server still runs: `/health` reports `aiConfigured: false`, the cutout
route works, and the AI routes answer `503 ai_unavailable`. The app then falls back to its on-device
engine.

## Run it locally

```bash
npm run server            # tsx server/index.ts, listens on :8787
```

Then point the app at it with `EXPO_PUBLIC_API_URL=http://localhost:8787` (use your machine's LAN
address when running the app on a phone).

Configuration comes from environment variables. The server also loads a `.env` file from the working
directory when there is one; variables already set in the environment win.

On start it prints one line:

```json
{
  "event": "listening",
  "port": 8787,
  "model": "claude-opus-5-5",
  "aiConfigured": true,
  "tokenRequired": false
}
```

`SIGINT` and `SIGTERM` stop it gracefully: it stops accepting connections, lets in-flight requests
finish for up to 10 seconds, then exits.

## Model credentials

The server builds the SDK client with no arguments, so the SDK resolves credentials itself, in this
order: `ANTHROPIC_API_KEY`, then `ANTHROPIC_AUTH_TOKEN`, then a signed-in `ant auth login` profile.

**On your own machine**, sign in with your browser, then start the server with `AI_ENABLED=1`:

```bash
ant auth login            # or set ANTHROPIC_API_KEY
AI_ENABLED=1 npm run server
```

`ant auth login` uses a Claude Console account, which is separate from claude.ai. There is no API key
to create: the SDK picks the sign-in up on its own. `AI_ENABLED=1` is needed because a profile cannot
be seen in the environment, and without it the server assumes there are no credentials. Usage is
billed to the Console organization you pick, exactly as with a key.

If you use Claude Code on the same machine and it warns that its own `/login` is expiring or has
ended, run `/login` there before going on. Otherwise Claude Code can switch to this sign-in without
asking, which sends the conversation so far to the Console organization and bills it.

Alternatively, set `ANTHROPIC_API_KEY` (create one in the Console). A key in the environment
overrides the sign-in; `ant auth status` shows which credential is active.

**Anywhere else** (a host, a container, CI), give the server a key through that platform's secret
store as `ANTHROPIC_API_KEY`. Never copy the sign-in's files or tokens to another machine.

Credentials are read by the SDK only. This server never logs them, never returns them, and does not
copy them into its own configuration.

## Environment variables

| Variable                | Default           | Meaning                                                                                                                                            |
| ----------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                  | `8787`            | Port to listen on                                                                                                                                  |
| `ANTHROPIC_API_KEY`     | unset             | Model credentials (see above). Turns AI on                                                                                                         |
| `ANTHROPIC_AUTH_TOKEN`  | unset             | Alternative bearer credential. Turns AI on                                                                                                         |
| `AI_ENABLED`            | unset             | `1`: turn AI on with neither variable set, relying on an `ant auth login` profile. `0`: turn AI off even if a key is present                       |
| `STYLIST_MODEL`         | `claude-opus-5-5` | Model id for every AI route. Must support adaptive thinking, effort and structured outputs                                                         |
| `AI_REFUSAL_FALLBACK`   | `1`               | Retry policy-declined requests on the provider's recommended fallback model, server-side. Set `0` if your account or model does not have that beta |
| `APP_API_TOKEN`         | unset             | Shared token required as `Authorization: Bearer <token>` on every `/v1` route. Must equal the app's `EXPO_PUBLIC_API_TOKEN`                        |
| `CORS_ORIGINS`          | empty             | Comma-separated browser origins allowed to call the server (`https://app.example.com,http://localhost:8081`). Empty or `*` allows any origin       |
| `RATE_LIMIT_PER_MINUTE` | `30`              | Requests per minute per client on `/v1` routes. `0` disables the limit                                                                             |
| `MAX_BODY_BYTES`        | `17048576`        | Largest request body. The default fits two images at the contract's maximum size plus the JSON around them                                         |
| `TRUST_PROXY`           | `0`               | `1`: take the client address from the last `X-Forwarded-For` entry. Only correct behind exactly one reverse proxy that appends to that header      |

Empty values count as unset. An invalid value stops the server at start with a message that names
the variable.

## How requests are handled

Every `/v1` request goes through the same steps, in this order:

1. **Token check**, when `APP_API_TOKEN` is set. Compared in constant time. Failure: `401 unauthorized`.
2. **Rate limit**: an in-memory token bucket per client, keyed by the verified token, or by client
   address when no token is configured. Failure: `429 rate_limited` with `Retry-After`.
3. **Body size limit**: a declared `Content-Length` over the limit is rejected before anything is
   read, and the body is read through a counter that stops at the limit. Failure: `413 payload_too_large`.
4. **Validation**: the body must be JSON (`Content-Type: application/json`) that matches the route's
   shared schema. Failure: `400 bad_request` with a short message naming the first invalid field.
   Request content is never echoed back. A body nested more than 32 levels deep, or with more than
   200 000 arrays, objects and separators, is refused before it is parsed (the largest request the
   contract allows has under 20 000), so a body built to be expensive to parse costs one pass over
   its bytes.
5. **Photos** are verified (the base64 decodes, the bytes are what `mediaType` says, sharp can read
   them) and then re-encoded before anything else happens to them.
6. **The AI call**, then a guard on its result: the shared response schema, plus rules tied to the
   request (ids must come from the request, outfits must be wearable, required garments present,
   already-seen outfits not repeated).

Errors use `ApiErrorBodySchema` with a matching status:

| Status | Code                | When                                                                                                                   |
| ------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 400    | `bad_request`       | Invalid request or unreadable image (also `404` with this code for an unknown route)                                   |
| 401    | `unauthorized`      | Missing or wrong token                                                                                                 |
| 413    | `payload_too_large` | Body over `MAX_BODY_BYTES`                                                                                             |
| 422    | `unusable_input`    | The photo does not show what the route needs (no outfit, no face, no garment); the message says what it should show    |
| 422    | `ai_refused`        | The model declined the request                                                                                         |
| 429    | `rate_limited`      | Too many requests from this client                                                                                     |
| 502    | `ai_bad_output`     | The model's answer could not be turned into a valid response                                                           |
| 503    | `ai_unavailable`    | No credentials, or the provider is rate limiting, overloaded or unreachable (`Retry-After` when the provider gave one) |
| 500    | `internal`          | Anything unexpected                                                                                                    |

Error messages are fixed strings. Stack traces, prompts, credentials and provider error bodies are
never returned.

With `stream: true` the chat route answers `text/event-stream`: `delta` frames with reply text as it
is written, then exactly one `done` or `error` frame (frames are `event: <type>` and `data: <json>`,
as in `StylistChatEventSchema`). Lines starting with `:` are keep-alive comments. Problems found
before the stream opens (bad request, no AI) are ordinary JSON errors; once it is open, failures
arrive as the `error` frame. Closing the connection cancels the upstream model request.

## Background removal

`POST /v1/images/cutout` uses no AI. It estimates the backdrop colour from the photo's border, flood
fills from the border in a perceptual colour space, softens the edge by about a pixel and returns a
PNG with a transparent background at the photo's upright dimensions.

It answers `applied: false` with the upload unchanged whenever the result cannot be trusted:

- the border is not one colour (a busy room, a strong gradient, a garment that covers much of the
  frame's edge);
- almost nothing or almost everything would be removed;
- what would be left does not look like a subject: mostly backdrop that drifted out of tolerance
  (the shadow of a white shirt that itself matched a white wall), an outline or sliver, many
  scattered pieces (the dark stripes of a striped top on a matching wall), or pieces only around
  the edge of the frame;
- the photo is under 32 px on a side, over 2048 x 2048 pixels, or the PNG would exceed the
  contract's image size.

The reason is logged as the request's `detail`. The checks err towards declining, so thin, winding
items (a necklace chain, a coiled belt) and pale garments with blurred edges are often left alone.
A colour rule has limits it cannot see past: white cuffs against a white wall go with the wall, a
garment that fills the whole frame is taken for the backdrop, and a white garment whose only trace
on a white wall is a broad hard-edged shadow can come back as that shadow. The app should let the
user keep the original.

## How the model is called

- One request per call, always streamed to the provider, with adaptive thinking and an explicit
  effort level per route.
- Replies use structured outputs, so the model returns JSON in a known shape. The server then clamps
  numbers, rounds levels, upper-cases hex colours, trims long strings, caps lists and drops anything
  that refers to a garment the request did not contain, and finally validates against the shared
  schema. If nothing valid remains the answer is `ai_bad_output`, never a made-up result.
- Server-side refusal fallbacks are on by default (`AI_REFUSAL_FALLBACK`): if a safety classifier
  declines a request, the provider retries it on its recommended fallback model within the same call.
  That retry is billed at the fallback model's rates.
- The wardrobe is sent as a cacheable prefix, so follow-up requests for the same wardrobe within a
  few minutes read it from the provider's prompt cache at a fraction of the input price.

Each completed model call logs one `ai_call` line with the model, stop reason, duration and token
counts.

## Security model, and its limits

What the server does:

- Keeps the model credentials off the device.
- Accepts only the shapes in the shared contract, with bounded sizes, bounds JSON nesting and value
  counts before parsing, and bounds image dimensions before decoding (a small file cannot expand
  into gigabytes of pixels).
- Limits request rate and body size, and compares the token in constant time.
- Treats everything the user supplies (garment names, chat text, text inside photos) as data. The
  prompts say so, and data is wrapped so it cannot close its own block. This lowers the risk of
  prompt injection; it does not remove it. The worst a successful injection can do here is produce a
  bad style answer for the person who sent it: the model has no tools and no access to other users.
- Logs one structured line per request (method, route, status, duration, a keyed hash of the client)
  and never logs tokens, addresses, image bytes, wardrobe contents or chat text.

What it does not do, and what production needs:

- **`APP_API_TOKEN` is not a secret.** It ships inside the app, where anyone can extract it, and on
  the web it is plainly visible. It keeps casual traffic out and nothing more. A public deployment
  needs real per-user authentication (accounts or signed, short-lived tokens issued by your backend,
  ideally with platform attestation) in place of the shared token.
- **Rate limiting is per process and per key.** With one shared token every install shares one
  bucket, which caps total spend but lets one busy user crowd out the others; without a token the key
  is the network address, which a determined caller can rotate. State is in memory: it resets on
  restart and is not shared between instances. Production needs per-user quotas enforced server-side
  in a shared store, plus spend limits on the provider account.
- **No TLS here.** Run it behind a reverse proxy or platform that terminates HTTPS, and set
  `TRUST_PROXY=1` only when exactly one such proxy is in front.
- **CORS is not access control.** It stops other websites from calling the server through a visitor's
  browser; it does nothing against a direct request.

## Privacy

The app sends photos and wardrobe details only after the user has agreed to AI features
(`settings.aiConsent`).

What reaches the model provider, per route:

- **Photos** (analyse, check, battle, colour analysis, shop): always re-encoded on this server first.
  The image is rotated upright, scaled to at most 1568 px on its long edge, converted to sRGB and
  written as a new JPEG with no metadata. EXIF, GPS position, camera details, timestamps and embedded
  thumbnails never leave the server. The original upload is not forwarded and not stored.
- **Wardrobe**: garment attributes, the names the user gave them, favourites and wear counts. Never
  the garment photos, brands, prices, purchase dates or notes: the app does not send those.
- **Style profile**: presentation, vibes, fit preference, liked, avoided and palette colours.
- **Context**: the date, the occasion, and weather numbers. The location name is dropped here.
- **Chat**: the conversation text.

Photos of people are handled with a narrow brief: the model is told to comment only on clothing,
colour and styling, never on body shape, weight, attractiveness, age, ethnicity or identity, and
never to try to identify anyone. Colour analysis is presented as a styling heuristic.

The cutout route never contacts the provider. This server stores nothing: no uploads, no wardrobes,
no chat history. The provider's own data handling and retention follow your agreement with them.

## Layout

```
server/
  index.ts            entry point: env, real dependencies, listen, graceful shutdown
  app.ts              createApp(deps): routes and pipeline, no listening (testable with app.request)
  config.ts           environment parsing
  context.ts          per-request types (client identity, log line)
  errors.ts           error vocabulary
  images.ts           upload verification and re-encoding
  jsonLimits.ts       nesting and value-count limits, checked before a body is parsed
  cutout.ts           background removal
  middleware/         auth, rate limit, body limit, error mapping, request log
  ai/
    types.ts          StylistAi: one method per AI route
    anthropic.ts      the real implementation
    prompts.ts        all prompt text
    schemas.ts        model-facing output schemas
    normalize.ts      model JSON to response shape (clamp, trim, cap, map)
    outfits.ts        request-bound outfit and id rules
    guard.ts          strict validation of every AI result
    replyStream.ts    streams the reply text out of the chat's JSON as it is written
```

Tests are colocated `*.test.ts` files and run with `npm test`. None of them touch the network: the
HTTP layer is driven with `app.request(...)` and a fake `StylistAi`, and the Anthropic adapter with a
stubbed client and a local `fetch`.
