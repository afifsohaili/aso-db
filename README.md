# ASO-DB

A local database tool for developers. Explore schemas visually, write SQL against PostgreSQL, and inspect query results.

## Quick Start

```bash
# Run with npx (no install)
npx asodb postgresql://user:pass@localhost:5432/dbname

# Or install globally
npm install -g asodb
asodb postgresql://user:pass@localhost:5432/dbname
```

> **ASO-DB runs in read-only mode by default.** Add `-w` or `--allow-write` to enable mutating queries. See [CLI Options](#cli-options).

## CLI Options

```
asodb [options] <postgresql-connection-string>
```

| Option | Description |
|--------|-------------|
| `-w`, `--allow-write` | **Enable write queries.** Without this flag, ASO-DB blocks INSERT, UPDATE, DELETE, and DDL. A red border appears on the page when writes are enabled as a safety warning. |
| `--no-open` | Do not open the browser automatically. |
| `--port <number>` | Run the server on a custom port (default: auto). |

### Examples

```bash
# Read-only mode (default) — safe for production
asodb postgresql://user:pass@localhost:5432/mydb

# Enable writes — for local development
asodb -w postgresql://user:pass@localhost:5432/mydb
asodb --allow-write postgresql://user:pass@localhost:5432/mydb

# Custom port, no browser
asodb --port 3333 --no-open postgresql://user:pass@localhost:5432/mydb
```

## Monorepo Structure

```
aso-db/
├── apps/
│   ├── web/          # Marketing site (Nuxt.js)
│   └── db/           # CLI tool (Nitro + Vite)
├── packages/
│   ├── shared/       # Shared types
│   └── components/   # Shared UI components
└── product.md        # Full product specification
```

## Development

```bash
# Install dependencies
pnpm install

# Run marketing site
pnpm dev

# Run CLI tool
pnpm dev:db
```

See [product.md](./product.md) for full specifications.
