# CLAUDE.md

Internal **Profitability Tracker**: tracks project/client profit (in NPR) from stand-up time allocation, core-member costs, invoices/payments, AMCs, VAT and write-offs. Product specs live in [docs/prds/](docs/prds/) (`v1-prd.md`, `v1.1-prd.md`) — read them before changing business logic.

## Monorepo layout

pnpm workspaces + Turborepo. Node >= 20.19, pnpm 10.

| Path | Package | What |
|---|---|---|
| `apps/api` | `@workspace/api` | NestJS 12 REST API + Socket.IO gateway (ESM, `.js` import suffixes required) |
| `apps/web` | `web` | TanStack Start (SPA mode) + React 19 + Tailwind v4 |
| `packages/database` | `@workspace/database` | Prisma 7 schema, migrations, seed; exports `prisma`, `PrismaClient`, model types/enums |
| `packages/ui` | `@workspace/ui` | shadcn/ui components (`@workspace/ui/components/*`) |

## Commands

Run from the repo root unless noted.

```bash
pnpm docker:up          # Postgres 16 (localhost:6432) + Redis 7 (localhost:6679)
pnpm db:migrate         # prisma migrate dev
pnpm db:seed            # seeds super admin, categories, Casbin policies
pnpm db:generate        # regenerate Prisma client (also runs before `dev`)
pnpm dev                # all apps; or pnpm dev:api / pnpm dev:web
pnpm build | lint | typecheck | format

# API tests (vitest + unplugin-swc), from apps/api
pnpm --filter @workspace/api test
pnpm --filter @workspace/api test:e2e
pnpm --filter @workspace/api exec vitest run src/auth/device-name.util.spec.ts   # single file
```

- Ports: web `4100`, API `4101`, Swagger at `http://localhost:4101/docs`.
- A single root `.env` (copy `.env.example`) is used by every package: API (`load-env.ts` + `ConfigModule`, validated by `apps/api/src/config/env.schema.ts`), Vite (`envDir` = repo root) and Prisma (`prisma.config.ts`). New env vars must also be added to `turbo.json` `globalEnv`.
- Lint: API uses `oxlint`, web uses ESLint (`@tanstack/eslint-config`). Prettier: no semicolons, double quotes, `es5` trailing commas, Tailwind class sorting (`cn`, `cva`). Note: much existing API code does use semicolons — match the surrounding file.
- Add shadcn components with `pnpm dlx shadcn@latest add <name> -c apps/web` (they land in `packages/ui/src/components`). A `shadcn` skill is available in `.claude/skills`.

## API architecture (`apps/api/src`)

- One Nest module per domain folder (`projects`, `standups`, `employees`, `core-members`, `invoices`, `amc`, `vat`, `write-offs`, `dashboard`, `profitability`, `snapshots`, `audit`, ...), each with `*.controller.ts`, `*.service.ts`, `dto/`. All registered in `app.module.ts`.
- Cross-cutting code lives in `_shared/` (decorators, interceptors, pagination, money/date utils, validators).
- **Response envelope**: `TransformResInterceptor` wraps every response as `{ data }` (or `{ data, meta }` if the handler returns that shape — used for pagination). Return `StreamableFile` for downloads.
- **Errors**: RFC 9457 Problem Details via `@camcima/nestjs-rfc9457` (`Rfc9457Module`, validation pipe exception factory in `configure-http.ts`). Throw standard Nest HTTP exceptions; don't hand-craft error bodies.
- **Validation**: global `ValidationPipe` with `whitelist` + `forbidNonWhitelisted` + implicit conversion — every accepted field must be declared on a class-validator DTO.
- **Auth**: JWT (passport-jwt) + WebAuthn passkeys (`auth/passkeys.service.ts`). Controllers use `@UseGuards(JwtAuthGuard, PoliciesGuard)` and `@CurrentUser()`.
- **Authorization**: Casbin (`casbin/model.conf`), policies stored in the DB `CasbinRule` table via the Prisma adapter. Subjects are `user:<id>`, assigned a role (`super_admin`, `admin`, `standup_taker`). Protect handlers with `@RequirePermission("<object>", "<action>")`; `*` wildcards allowed. Default policies are in `packages/database/prisma/seed.ts`; when adding a new permission object, update the seed **and** provide SQL for existing databases (see `packages/database/scripts/*.sql`).
- **Audit**: mutating operations call `auditService.write({...})` (`AuditLog` model, super-admin only view). Keep this when adding mutations.
- **Background work**: BullMQ queues (`queues/`: mail, profitability recalculation) on Redis; cron jobs in `jobs/jobs.service.ts` (hourly project auto-extend + AMC reminders; nightly stand-up auto-absent and idle-assignment release, in `Asia/Kathmandu` time).
- **Realtime stand-ups**: `collab/standup-collab.gateway.ts` — Socket.IO namespace `/standup-collab`, one in-memory Yjs doc per stand-up room, JWT-authenticated, persisted to Postgres with serialized persist chains and evicted 60 s after the room empties. Web counterpart: `apps/web/src/lib/standup-collab.ts`, `standup-yjs-entry.ts`. This area changes often; read recent commits before editing.
- Observability via `@nestjs/observe` (`OBSERVE_APP_KEY`/`OBSERVE_APP_SECRET`); bootstrap fails without a valid instrument.
- `.cursor/rules/clean-nestjs-typescript-cursor-rules.mdc` holds the API style guide (explicit types, no `any`, kebab-case files, verb-named functions, RO-RO params, JSDoc on public methods).

## Money, dates, BigInt

- **All money is integer paisa** (1 NPR = 100 paisa) stored as Prisma `BigInt`. Convert only at the edges with `_shared/utils/money.util.ts` (API) and `apps/web/src/lib/money.ts` (web: `nprToPaisa`, `paisaToNpr`, `formatNpr`, `parseNprInput`).
- `enableBigIntJson()` makes BigInt serialize as a string in JSON — the web receives money as strings.
- Business dates are Nepal time (`Asia/Kathmandu`); use `_shared/utils/date.util.ts` / `apps/web/src/lib/dates.ts`.

## Database (`packages/database`)

- Schema: `prisma/schema.prisma`; client generated to `src/generated/prisma` (don't edit). Package is consumed from `dist/`, so the API needs `db:generate`/build after schema changes.
- Create migrations with `pnpm db:migrate` (name them descriptively); never edit applied migrations.
- When adding a model/enum used by the API, export it from `packages/database/src/index.ts`.

## Web architecture (`apps/web/src`)

- File-based routing (`routes/`; `routeTree.gen.ts` is generated — don't edit). `_app.tsx` is the authenticated layout; pages under `routes/_app/<domain>/` (e.g. `$id.tsx` detail pages). `login.tsx`, `change-password.tsx` are public.
- No data-fetching library: call `api<T>(path, opts)` from `lib/api.ts`, which prefixes `/api`, attaches the bearer token (`localStorage["pt_token"]`), and throws `ApiError`. Responses are typed as `Envelope<T>` / `PaginatedEnvelope<T>`.
- Vite dev/preview proxies `/api` (prefix stripped) and `/socket.io` to the API; in production nginx does the same (see [docs/ubuntu-nginx-deploy.md](docs/ubuntu-nginx-deploy.md)).
- Shared domain types in `lib/types.ts`, role labels in `lib/roles.ts`, permission checks in `lib/access.ts`, auth context in `lib/auth.tsx`. App components in `components/` (grouped by domain subfolders); primitives from `@workspace/ui`. Icons: `@tabler/icons-react`. Rich text: Lexical.

## Deployment

`scripts/deploy.sh` (Ubuntu): requires a clean tree, pulls, starts docker compose, installs, migrates, builds, seeds, copies web output to `WEB_ROOT` (default `/var/www/tracker`), and runs the API via PM2 (`ecosystem.config.cjs`, `apps/api/dist/main.js`).
