# Graph Report - insetive tracking  (2026-11-24)

## Corpus Check
- 132 files · ~105,004 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 17 file(s) not represented in the graph (top: .css 7, (none) 7, .example 1)

## Summary
- 1033 nodes · 2027 edges · 60 communities (57 shown, 3 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 104 edges (avg confidence: 0.91)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `235344a1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- App.jsx
- PRD: Aplikasi Pemantauan Insentif Penjualan Web
- server/package.json
- client/package.json
- PRD: Aplikasi Pemantauan Insentif Penjualan Web — Requirements & Workflow
- PRD: Aplikasi Pemantauan Insentif Penjualan Web — Design & UI/UX
- Dashboard Home Design
- devDependencies
- Architecture (current, as built 2026-11-09)
- Insetif.jsx
- .oxlintrc.json
- scripts
- React + Vite
- aglis.js
- The run
- tasteskill v2 (`design-taste-frontend`)
- AglisSync.jsx
- Layout.jsx
- Master.jsx
- button.jsx
- routes/criteria.js
- Review Focus
- db.js
- Dokumen Insentif SPV — Design Doc
- positions.js
- index.js
- Button
- react
- dependencies
- scripts
- dev.js
- components.json
- users.js
- documents.js
- ref_node_fs
- Incentive Document Format Design
- Deploy
- lucide-react
- dependencies
- Review Focus
- excel-export.js
- Manual Deployment Steps (Major Updates)
- Review Focus
- Review Focus
- SQLite Auth and Incentive Documents Design
- Hierarchical Sales Position Assignment
- Master Data Rename + User Row Actions — Design
- Dev Quick-Login Buttons — Design
- Design: Chakra removal + shadcn (21st.dev-style) component layer
- Insetif document list layout
- dev-auth.js
- ref_vitest
- vite.config.js
- seed-dummy-docs.js
- compilerOptions
- export.js
- Master Data Rename + User Row Actions Implementation Plan

## God Nodes (most connected - your core abstractions)
1. `apiRequest()` - 42 edges
2. `App()` - 38 edges
3. `Master()` - 38 edges
4. `Button()` - 31 edges
5. `Insetif()` - 27 edges
6. `SpvDocument()` - 27 edges
7. `react` - 25 edges
8. `createDocumentsRouter()` - 22 edges
9. `Dashboard()` - 20 edges
10. `Documents()` - 19 edges

## Surprising Connections (you probably didn't know these)
- `Task 4: Quick-login buttons on the login page` --references--> `App()`  [INFERRED]
  docs/superpowers/plans/2026-11-02-dev-quick-login.md → client/src/App.jsx
- `How it gets built (decided)` --references--> `deleteUser()`  [INFERRED]
  docs/superpowers/specs/2026-11-02-master-data-user-actions-design.md → client/src/api.js
- `Task 3: Update Master.jsx account form - branch-filtered position dropdown` --references--> `listPositions()`  [INFERRED]
  docs/superpowers/plans/2026-11-06-hierarchical-sales-position.md → client/src/api.js
- `Task 1: Remove header buttons and restructure desktop header` --references--> `Button()`  [INFERRED]
  docs/superpowers/plans/2026-11-05-insetif-list-layout.md → client/src/components/ui/button.jsx
- `Task 4: Remove header buttons from mobile header` --references--> `Button()`  [INFERRED]
  docs/superpowers/plans/2026-11-05-insetif-list-layout.md → client/src/components/ui/button.jsx

## Import Cycles
- None detected.

## Communities (60 total, 3 thin omitted)

### Community 0 - "App.jsx"
Cohesion: 0.05
Nodes (77): canManageAdmin(), createDocument(), deleteDocument(), errMsg(), fetchCriteriaFiltered(), finalizeDocument(), getDocument(), getDocumentHistory() (+69 more)

### Community 1 - "PRD: Aplikasi Pemantauan Insentif Penjualan Web"
Cohesion: 0.08
Nodes (23): 1. Penggunaan Akun, 2. Pembuatan Dokumen, 3. Draft & Final, 4. Penggantian Nama Sales, Alur Produk (Alur Insentif), Aturan Bisnis, BM (Branch Manager), Definisi Role (+15 more)

### Community 2 - "server/package.json"
Cohesion: 0.10
Nodes (18): cookie-parser, cors, express-rate-limit, helmet, author, description, devDependencies, supertest (+10 more)

### Community 3 - "client/package.json"
Cohesion: 0.10
Nodes (20): imports, vitest, name, private, type, version, @astryxdesign/cli, @astryxdesign/core (+12 more)

### Community 4 - "PRD: Aplikasi Pemantauan Insentif Penjualan Web — Requirements & Workflow"
Cohesion: 0.10
Nodes (20): 1. Penggunaan Akun, 2. Pembuatan Dokumen, 3. Draft & Final, 4. Penggantian Nama Sales, Alur Produk (Alur Insentif), Aturan Bisnis, Definisi Role, Dokumen Insentif (BM) (+12 more)

### Community 5 - "PRD: Aplikasi Pemantauan Insentif Penjualan Web — Design & UI/UX"
Cohesion: 0.18
Nodes (10): Color System (Status), Komponen UI, Layout SPV/BM (Sama struktur tabel), PDF Export Layout, PRD: Aplikasi Pemantauan Insentif Penjualan Web — Design & UI/UX, Responsive Breakpoints, Spacing Scale, Tree View (Agregasi) (+2 more)

### Community 6 - "Dashboard Home Design"
Cohesion: 0.18
Nodes (10): Anti-goals, Builder decisions left, Dashboard Home Design, Dashboard layout, Goals, Implementation boundaries, Intent, Non-goals (+2 more)

### Community 7 - "devDependencies"
Cohesion: 0.18
Nodes (11): devDependencies, autoprefixer, oxlint, postcss, shadcn, tailwindcss, @types/react, @types/react-dom (+3 more)

### Community 8 - "Architecture (current, as built 2026-11-09)"
Cohesion: 0.20
Nodes (8): Architecture (current, as built 2026-11-09), Guardrails (do not change function), Run, Stack, Insentif Tracking, Jalankan, Login, Stack

### Community 9 - "Insetif.jsx"
Cohesion: 0.05
Nodes (71): ListPager(), Badge(), badgeVariants, buttonVariants, SelectContent(), SelectItem(), SelectScrollDownButton(), SelectScrollUpButton() (+63 more)

### Community 10 - ".oxlintrc.json"
Cohesion: 0.33
Nodes (5): plugins, rules, react/only-export-components, react/rules-of-hooks, $schema

### Community 11 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, lint, preview, test

### Community 12 - "React + Vite"
Cohesion: 0.50
Nodes (3): Expanding the Oxlint configuration, React Compiler, React + Vite

### Community 13 - "aglis.js"
Cohesion: 0.09
Nodes (39): assertReadOnly(), close(), fs, getPool(), loadConfig(), LOCAL_ENV, path, queryReadOnly() (+31 more)

### Community 14 - "The run"
Cohesion: 0.11
Nodes (17): 10. Report, 1. Read the brief and the project, 2. Write the argument, 3. Draw the direction, 4. Find the idea, 5. Write the words, 6. Build it, still, 7. Gate (+9 more)

### Community 15 - "tasteskill v2 (`design-taste-frontend`)"
Cohesion: 0.29
Nodes (6): Contents, How it works, Install, Notes, Requirements, tasteskill v2 (`design-taste-frontend`)

### Community 16 - "AglisSync.jsx"
Cohesion: 0.36
Nodes (11): actionLabel(), AglisSync(), CompactCheckbox(), CompactTableWithCheckbox(), formatDate(), formatDuration(), isLocalhost(), MASTER_TABLES (+3 more)

### Community 17 - "Layout.jsx"
Cohesion: 0.26
Nodes (10): Avatar(), DOC_CHILDREN, isLocalhost(), Layout(), LiveClock(), NAV, SideNav(), logout() (+2 more)

### Community 18 - "Master.jsx"
Cohesion: 0.10
Nodes (47): apiRequest(), buildUrl(), createBranch(), createBrand(), createDivision(), createPosition(), createPrincipal(), createRegion() (+39 more)

### Community 19 - "button.jsx"
Cohesion: 0.39
Nodes (5): Checkbox(), checkboxVariants, @base-ui/react, class-variance-authority, cn

### Community 21 - "routes/criteria.js"
Cohesion: 0.43
Nodes (6): createCriteriaRouter(), express, isValidText(), { requireAuth, requireRole }, createTestApp(), writeAudit()

### Community 22 - "Review Focus"
Cohesion: 0.29
Nodes (6): Dev Quick-Login Buttons Implementation Plan, Global Constraints, Review Focus, Task 2: Mount the router and verify against the live server, Task 3: Client `devLogin()` API function with test, Task 4: Quick-login buttons on the login page

### Community 23 - "db.js"
Cohesion: 0.15
Nodes (10): crypto, Database, defaultDatabasePath(), fs, hashPassword(), path, SCHEMA_PATH, seedDatabase() (+2 more)

### Community 24 - "Dokumen Insentif SPV — Design Doc"
Cohesion: 0.09
Nodes (22): Anti-goals, Approaches yang dipertimbangkan, Cakupan officer (diputuskan human partner), Constraints, Dokumen Insentif SPV — Design Doc, Goals, Golongan, Identitas dokumen (+14 more)

### Community 25 - "positions.js"
Cohesion: 0.38
Nodes (6): createPositionsRouter(), express, hierarchyError(), { requireAuth, requireRole }, appFor(), VALID_TYPES

### Community 26 - "index.js"
Cohesion: 0.08
Nodes (24): allowedOrigins, app, { authLimiter }, clientDist, { configureAuthDatabase, requireAuth, requireRole }, cookieParser, cors, createAglisRouter (+16 more)

### Community 27 - "Button"
Cohesion: 0.22
Nodes (7): Button(), Dialog(), DialogContent(), DialogFooter(), DialogOverlay(), DialogPortal(), Task 7: shadcn controls across screens + full gate

### Community 28 - "react"
Cohesion: 0.15
Nodes (13): api, ToastContext, ToastProvider(), Input(), AuthContext, AuthProvider(), devLogin(), login() (+5 more)

### Community 30 - "dependencies"
Cohesion: 0.25
Nodes (8): dependencies, better-sqlite3, cookie-parser, cors, exceljs, express, express-rate-limit, helmet

### Community 31 - "scripts"
Cohesion: 0.50
Nodes (4): scripts, dev, start, test

### Community 34 - "dev.js"
Cohesion: 0.09
Nodes (19): better-sqlite3, Database, dataDir, fs, path, prodDb, { start }, Database (+11 more)

### Community 37 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 38 - "users.js"
Cohesion: 0.20
Nodes (14): createSession(), crypto, deleteSession(), hashPassword(), validatePassword(), validateUsername(), verifyPassword(), cleanAvatarColor() (+6 more)

### Community 39 - "documents.js"
Cohesion: 0.09
Nodes (38): Global Constraints, Incentive Document Format Implementation Plan, Review Focus, Task 1: Server — criteria_rows API + seed formats, Task 2: Client — Documents.jsx rewrite with golongan hierarchy + kriteria table, resolveSalesmanPositionId(), createDocumentsRouter(), decodeKwitansi() (+30 more)

### Community 41 - "ref_node_fs"
Cohesion: 0.15
Nodes (9): COMPRESSIBLE, DIST, walk(), devLogin(), main(), sleep(), devLogin(), main() (+1 more)

### Community 51 - "Incentive Document Format Design"
Cohesion: 0.13
Nodes (14): API changes, Approaches considered, Calculations, Client changes, Constraints, Data flow, Decisions (from builder check), Design (+6 more)

### Community 59 - "Deploy"
Cohesion: 0.17
Nodes (11): 1. Clone + build, 2. User + environment, 3. Service API, 4. nginx + HTTPS, 5. Verifikasi, Catatan, Deploy, Docker (disarankan) (+3 more)

### Community 60 - "lucide-react"
Cohesion: 0.53
Nodes (4): ConfirmCtx, ConfirmProvider(), Modal(), lucide-react

### Community 64 - "dependencies"
Cohesion: 0.12
Nodes (16): dependencies, @astryxdesign/cli, @astryxdesign/core, @astryxdesign/theme-neutral, @base-ui/react, class-variance-authority, cn, @fontsource/inter (+8 more)

### Community 65 - "Review Focus"
Cohesion: 0.18
Nodes (10): Global Constraints, Review Focus, Rollback and migration notes, SQLite Auth and Incentive Documents Implementation Plan, Task 2: Add secure sessions and role authorization, Task 3: Add Super Admin user management and master data APIs, Task 4: Add formats and criteria snapshots, Task 5: Add document creation, flexible Golongan rows, finalization, and correction audit (+2 more)

### Community 66 - "excel-export.js"
Cohesion: 0.07
Nodes (36): Global Constraints, Insetif document list layout Implementation Plan, Review Focus, Task 1: Remove header buttons and restructure desktop header, Task 2: Restructure desktop filter grid — search on its own row, Task 3: Replace desktop document cards with horizontal rows, Task 4: Remove header buttons from mobile header, Task 5: Restructure mobile filter grid — search on its own row (+28 more)

### Community 70 - "Manual Deployment Steps (Major Updates)"
Cohesion: 0.20
Nodes (9): Branch Protection, CI/CD Secrets Required (GitHub Repository Settings → Secrets → Actions), Environment Variables (.env on server), Manual Deploy Sequence, Manual Deployment Steps (Major Updates), PM2 Management, Prerequisites, Rollback (if needed) (+1 more)

### Community 71 - "Review Focus"
Cohesion: 0.22
Nodes (8): Chakra Removal + shadcn (21st.dev-style) Layer Implementation Plan, Global Constraints, Review Focus, Task 1: Checkpoint user WIP, Task 2: Install ui-ux-pro-max skill, Task 3: shadcn init + component set, Task 4: Palette bridge (theme.js → CSS variables), Task 6: Delete all remaining Chakra

### Community 72 - "Review Focus"
Cohesion: 0.20
Nodes (9): Global Constraints, Hierarchical Sales Position Assignment Implementation Plan, Review Focus, Review Focus Test Additions, Task 1: Add position_id column to users table migration, Task 2: Extend user API routes for position_id, Task 3: Update Master.jsx account form - branch-filtered position dropdown, Task 4: Update Dashboard to show (sales_code username) for SALES positions (+1 more)

### Community 76 - "SQLite Auth and Incentive Documents Design"
Cohesion: 0.22
Nodes (8): API boundary, Data model, Document behavior, Intent, Migration, Non-goals, Roles and access, SQLite Auth and Incentive Documents Design

### Community 77 - "Hierarchical Sales Position Assignment"
Cohesion: 0.22
Nodes (8): Approaches, Constraints, Design, Goals, Hierarchical Sales Position Assignment, Intent, Non-goals, Verification

### Community 79 - "Master Data Rename + User Row Actions — Design"
Cohesion: 0.25
Nodes (7): Approaches considered, Goals, How it gets built (decided), Intent, Master Data Rename + User Row Actions — Design, Non-goals / anti-goals, Open items

### Community 81 - "Dev Quick-Login Buttons — Design"
Cohesion: 0.25
Nodes (7): Approaches considered, Dev Quick-Login Buttons — Design, Goals, How it gets built (decided), Intent, Non-goals / anti-goals, Open items

### Community 83 - "Design: Chakra removal + shadcn (21st.dev-style) component layer"
Cohesion: 0.25
Nodes (7): Approaches considered, Design: Chakra removal + shadcn (21st.dev-style) component layer, Goals, How, Intent, Non-goals / anti-goals, What's left to the builder

### Community 84 - "Insetif document list layout"
Cohesion: 0.25
Nodes (7): Approaches, Goals, Insetif document list layout, Intent, Interaction and responsive rules, Non-goals, Verification

### Community 85 - "dev-auth.js"
Cohesion: 0.28
Nodes (7): createDevAuthRouter(), { createSession }, crypto, DEV_USERS, express, notFound(), createTestApp()

### Community 86 - "ref_vitest"
Cohesion: 0.22
Nodes (14): Task 1: Add SQLite database foundation, Task 1: Server dev-login route with tests, express, supertest, migrateDatabase(), openDatabase(), configureAuthDatabase(), crypto (+6 more)

### Community 89 - "vite.config.js"
Cohesion: 0.29
Nodes (5): manualChunks(), Build config, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 91 - "seed-dummy-docs.js"
Cohesion: 0.18
Nodes (8): brands, criteria, db, format, monthsCount, { openDatabase }, owner, sales

### Community 102 - "compilerOptions"
Cohesion: 0.40
Nodes (4): compilerOptions, baseUrl, paths, include

### Community 121 - "export.js"
Cohesion: 0.14
Nodes (11): createExportRouter(), crypto, { execFile }, express, fs, os, path, { promisify } (+3 more)

### Community 124 - "Master Data Rename + User Row Actions Implementation Plan"
Cohesion: 0.29
Nodes (6): Global Constraints, Master Data Rename + User Row Actions Implementation Plan, Review Focus, Task 1: Rename page to Master Data, Task 2: Reusable create/edit form + pencil icon, Task 3: Delete icon replacing Nonaktifkan

## Knowledge Gaps
- **16 isolated node(s):** `@astryxdesign/cli`, `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@fontsource/inter`, `@stylexjs/stylex` (+11 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 520 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `react` to `App.jsx`, `client/package.json`, `Insetif.jsx`, `AglisSync.jsx`, `Layout.jsx`, `Master.jsx`, `button.jsx`, `card.jsx`, `Button`, `lucide-react`, `breadcrumb.jsx`?**
  _High betweenness centrality (0.068) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `App()` (e.g. with `Task 2: Add dashboard and navigation composition` and `Task 4: Quick-login buttons on the login page`) actually correct?**
  _`App()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `@astryxdesign/cli`, `@astryxdesign/core`, `@astryxdesign/theme-neutral` to the rest of the system?**
  _16 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `App.jsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05455251407493691 - nodes in this community are weakly interconnected._
- **Why does `Button()` connect `Button` to `App.jsx`, `excel-export.js`, `Insetif.jsx`, `react`, `AglisSync.jsx`, `Layout.jsx`, `Master.jsx`, `button.jsx`, `lucide-react`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `Button()` (e.g. with `Task 5: Layout.jsx off Chakra` and `Task 7: shadcn controls across screens + full gate`) actually correct?**
  _`Button()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Should `PRD: Aplikasi Pemantauan Insentif Penjualan Web` be split into smaller, more focused modules?**
  _Cohesion score 0.08333333333333333 - nodes in this community are weakly interconnected._