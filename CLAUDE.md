# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build Commands

### Backend (Java/Maven)

```bash
# Clean build (skip tests)
mvn clean package -DskipTests -Dspotless.skip=true

# Run all tests
mvn test

# Run single test class
mvn test -Dtest=ClassName

# Full CI build
mvn -B package --file pom.xml
```

**Requirements:** Java 21, Maven

### Frontend (pnpm/React — new console)

```bash
cd webapp/apps/console

# Install dependencies (run from webapp/ workspace root)
pnpm install

# Start dev server (port 8794)
pnpm --config.verify-deps-before-run=false run dev

# Six quality gates (all required before merge)
pnpm --config.verify-deps-before-run=false run typecheck   # tsc, app + chat-ui + e2e configs
pnpm --config.verify-deps-before-run=false run lint        # eslint + stylelint, 0 errors
pnpm --config.verify-deps-before-run=false run test        # vitest + Testing Library + MSW
pnpm --config.verify-deps-before-run=false run build       # tsc -b + vite build + route manifest
pnpm --config.verify-deps-before-run=false run size        # size-limit budget per chunk
pnpm --config.verify-deps-before-run=false run e2e         # Playwright (webServer: vite 8794)
```

**Requirements:** Node.js 22.18+, pnpm 10. All pnpm invocations must set `--config.verify-deps-before-run=false` (workspace verify-deps re-links node_modules on every run and is extremely slow).

### Quick Start

```bash
# Build full release
./assembly/bin/supersonic-build.sh standalone

# Start service
./assembly/bin/supersonic-daemon.sh start

# Stop service
./assembly/bin/supersonic-daemon.sh stop
```

Visit http://localhost:9080 after startup.

## Architecture Overview

SuperSonic unifies **Chat BI** (LLM-powered) and **Headless BI** (semantic layer) paradigms.

### Core Modules

```
supersonic/
├── auth/           # Authentication & authorization (SPI-based)
├── chat/           # Chat BI module - LLM-powered Q&A interface
├── common/         # Shared utilities
├── headless/       # Headless BI - semantic layer with open API
├── launchers/      # Application entry points
│   ├── standalone/ # Combined Chat + Headless (default)
│   ├── chat/       # Chat-only service
│   └── headless/   # Headless-only service
└── webapp/         # Frontend workspace: apps/console (new console) + packages/chat-ui (shared chat components)
```

### Data Flow

1. **Knowledge Base**: Extracts schema from semantic models, builds dictionary/index for schema mapping
2. **Schema Mapper**: Identifies metrics/dimensions/entities/values in user queries
3. **Semantic Parser**: Generates S2SQL (semantic SQL) using rule-based and LLM-based parsers
4. **Semantic Corrector**: Validates and corrects semantic queries
5. **Semantic Translator**: Converts S2SQL to executable SQL

### Key Entry Points

- `StandaloneLauncher.java` - Combined service with `scanBasePackages: ["com.tencent.supersonic", "dev.langchain4j"]`
- `ChatLauncher.java` - Chat BI only
- `HeadlessLauncher.java` - Headless BI only

## Key Technologies

**Backend:** Spring Boot 3.3.9, MyBatis-Plus 3.5.10.1, LangChain4j 0.36.2, JSqlParser 4.9, Calcite 1.38.0

**Frontend (new console, sole frontend since P7):** React 19 + Vite 6 + React Router 7 + TanStack Query + zero-AntD design tokens at `webapp/apps/console`, shared chat components at `webapp/packages/chat-ui` — see `webapp/apps/console/AGENTS.md` for rules. Spring serves it as the single entry: `/webapp/**` navigation forwards to `/webapp-next/index.html` (WebConfig), static assets at `/webapp-next/assets/**` immutable-cached. The legacy app (`supersonic-fe`, `chat-sdk`) was deleted in P7 (2026-12-28); rollback = redeploy a previous build. Migration plan: [docs/plans/webapp-refactor-plan.md](docs/plans/webapp-refactor-plan.md).

**Databases:** MySQL, PostgreSQL (with pgvector), H2, ClickHouse, StarRocks, Presto, Trino, DuckDB

## Testing

**Java tests:** JUnit 5, Mockito. Located in `src/test/java/` of each module.

**Frontend tests:** the console at `webapp/apps/console` uses Vitest + Testing Library + MSW + Playwright (CI-gated, six quality gates above)

**Evaluation scripts:** Python scripts in `evaluation/` directory for Text2SQL accuracy testing.

## Related Documentation

- [README.md](README.md) - English documentation
- [README_CN.md](README_CN.md) - Chinese documentation
- [Evaluation Guide](evaluation/README.md) - Text2SQL evaluation process
