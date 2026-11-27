# Graph Report - unit-selfservice-portal  (2026-11-27)

## Corpus Check
- Corpus is ~9,578 words - fits in a single context window. You may not need a graph.

## Summary
- 201 nodes · 358 edges · 14 communities (10 shown, 4 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 6 edges (avg confidence: 0.82)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Auth, Roles & Scoped Data
- Lint & Drizzle Tooling
- Next/Clerk Config
- Project Rules & Repo Split
- TypeScript Config
- npm Scripts
- Dashboard & Task Flow
- Local DB Seeding
- Contract Generator
- Submission Sync Tables
- Runtime Dependencies

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 16 edges
2. `scripts` - 13 edges
3. `drizzle-orm` - 11 edges
4. `requireSession` - 9 edges
5. `CLAUDE.md (project instructions)` - 9 edges
6. `next` - 8 edges
7. `server-only` - 8 edges
8. `devAuthEmail()` - 7 edges
9. `Session` - 7 edges
10. `Submission sync (portal to local, append-only, staged)` - 7 edges

## Surprising Connections (you probably didn't know these)
- `Local dev auth bypass (DEV_AUTH_EMAIL)` --conceptually_related_to--> `requireSession`  [INFERRED]
  docs/ARCHITECTURE.md → src/lib/auth/session.ts
- `Deny-by-default role and reporting scoping` --rationale_for--> `employeeScope`  [INFERRED]
  CLAUDE.md → src/lib/data/scope.ts
- `Submission sync (portal to local, append-only, staged)` --shares_data_with--> `learning_entries table`  [EXTRACTED]
  docs/ARCHITECTURE.md → src/db/schema.ts
- `Submission sync (portal to local, append-only, staged)` --shares_data_with--> `ai_achievements table`  [EXTRACTED]
  docs/ARCHITECTURE.md → src/db/schema.ts
- `Append-only audit log rule` --rationale_for--> `audit_log table`  [EXTRACTED]
  CLAUDE.md → src/db/schema.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Authentication to scoped data access flow** — src_proxy, src_lib_auth_session_requiresession, src_lib_data_scope_employeescope, src_lib_data_audit_auditinsert [EXTRACTED 1.00]
- **Schema to contract to GP repo sync** — src_db_schema, contract_portal_schema, concept_gp_repo, rule_schema_change_workflow [EXTRACTED 1.00]
- **Portal security principles** — rule_no_compensation_data, rule_data_layer_only_db, rule_deny_by_default, rule_server_only_credentials, rule_audit_append_only, rule_preview_synthetic_db [EXTRACTED 1.00]

## Communities (14 total, 4 thin omitted)

### Community 0 - "Auth, Roles & Scoped Data"
Cohesion: 0.12
Nodes (23): drizzle-orm, server-only, db, assignments table, audit_log table, employees table, now, projects table (+15 more)

### Community 1 - "Lint & Drizzle Tooling"
Cohesion: 0.08
Nodes (27): eslintConfig, devDependencies, drizzle-kit@^0.31.11, eslint@^9, eslint-config-next@16.4.6, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, tsx@^4.23.15 (+19 more)

### Community 2 - "Next/Clerk Config"
Cohesion: 0.12
Nodes (18): nextConfig, @clerk/nextjs@^7.10.10, next@16.4.6, react@19.3.0, @clerk/nextjs, next, react, clerkWrapped() (+10 more)

### Community 4 - "TypeScript Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 5 - "npm Scripts"
Cohesion: 0.15
Nodes (13): scripts, build, contract, contract:check, db:generate, db:local, db:migrate, db:studio (+5 more)

### Community 6 - "Dashboard & Task Flow"
Cohesion: 0.30
Nodes (8): logTask(), Dashboard(), Home(), requireSession, createTaskEntry(), listMyProjects(), listTaskEntries(), DataError

### Community 7 - "Local DB Seeding"
Cohesion: 0.27
Nodes (7): Db, E(), main(), migrateDb(), openDb(), seedSynthetic(), Role

### Community 8 - "Contract Generator"
Cohesion: 0.33
Nodes (5): buildContract(), path, SENSITIVE, ALL_TABLES, SYNC_DIRECTION

### Community 9 - "Submission Sync Tables"
Cohesion: 0.29
Nodes (5): ai_achievements table, form_definitions table, form_submissions table, learning_entries table, task_entries table

### Community 10 - "Runtime Dependencies"
Cohesion: 0.29
Nodes (7): dependencies, drizzle-orm@^0.45.4, @libsql/client@^0.18.0, react-dom@19.3.0, server-only@^0.0.1, @libsql/client, react-dom

## Knowledge Gaps
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `drizzle-orm` connect `Auth, Roles & Scoped Data` to `Contract Generator`, `Lint & Drizzle Tooling`, `Runtime Dependencies`, `Local DB Seeding`?**
  _High betweenness centrality (0.138) - this node is a cross-community bridge._
- **Should `Auth, Roles & Scoped Data` be split into smaller, more focused modules?**
  _Cohesion score 0.11904761904761904 - nodes in this community are weakly interconnected._
- **Why does `scripts` connect `npm Scripts` to `Lint & Drizzle Tooling`?**
  _High betweenness centrality (0.101) - this node is a cross-community bridge._
- **Should `Lint & Drizzle Tooling` be split into smaller, more focused modules?**
  _Cohesion score 0.08333333333333333 - nodes in this community are weakly interconnected._
- **Why does `next` connect `Next/Clerk Config` to `Lint & Drizzle Tooling`, `Dashboard & Task Flow`?**
  _High betweenness centrality (0.085) - this node is a cross-community bridge._
- **Should `Next/Clerk Config` be split into smaller, more focused modules?**
  _Cohesion score 0.12 - nodes in this community are weakly interconnected._
- **Should `TypeScript Config` be split into smaller, more focused modules?**
  _Cohesion score 0.10526315789473684 - nodes in this community are weakly interconnected._