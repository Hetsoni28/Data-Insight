<div align="center">

<img src="../.github/assets/readme/header-frontend.svg" alt="Data Insight frontend" width="100%">

</div>

<br>

The web app: the public site, the sign-in pages, one dashboard area for each company role and the owner console. It talks only to the [backend API](../backend/README.md). For an overview of the whole project, see the [main README](../README.md).

## Run it

```bash
npm install
cp .env.example .env.local        # NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
npm run dev                       # http://localhost:3000
```

| Command | What it does |
|:--|:--|
| `npm run dev` | Development server. Pages are built the first time you open them. |
| `npm run dev:clean` | The same, after deleting the `.next` cache. Use it when pages act strangely. |
| `npm run build` then `npm start` | The fast production version. `start_fast.bat` does both on Windows. |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Type check |

## Where things are

```text
src/
├── app/
│   ├── page.tsx                 public site
│   ├── login, register, …       sign-in, request access, password reset, invitations
│   ├── owner/dashboard/         owner console: companies, users, billing, storage, AI, security
│   ├── organization-admin/      company admin
│   ├── manager/                 ┐
│   ├── analyst/                 ├ one area per role, built from the same pages
│   ├── viewer/                  ┘
│   └── share/[token]/           public links to datasets and reports
├── components/
│   ├── ui/                      base parts: buttons, dialogs, menus, sheets
│   ├── atoms/ molecules/        small pieces: logo, badges, menus, breadcrumbs
│   ├── organisms/               full sections: tables, the Copilot chat, the header and footer
│   ├── layouts/dashboard/       the sidebar, header and footer around every dashboard
│   └── charts/                  chart sections that load only when shown, to keep pages light
├── lib/                         API calls (one file per area), api.ts, colors, helpers
├── store/                       Zustand: signed-in user, workspace, sidebar, dashboard builder
├── hooks/                       sign-in state, live updates over WebSockets
└── proxy.ts                     keeps each role inside its own area
```

## How it fits together

- **API calls** go through `lib/api.ts`. It adds the sign-in token, and when the token runs out it refreshes it once and repeats the request. Pages call the functions in `lib/*.service.ts`, never `fetch` directly.
- **Server data** is loaded with TanStack Query. That handles caching, loading states and refreshing after a change. **Local state**, such as the sidebar or the chosen workspace, lives in small Zustand stores.
- **Roles.** `proxy.ts` sends each person to their own area, and the sidebar only shows what their role and custom role allow. This is for convenience only: the API checks every permission again.
- **Support access.** When the owner signs in as a customer, `lib/supportAccess.ts` keeps the owner's own sign-in aside, and an amber bar offers "Return to my account" on every page.

## Look and feel

- **Colors.** Emerald and slate. The sidebar is `#0b3d2b` and the public footer is `#052e21`. Charts take their colors from `lib/chartColors.ts`, so every chart matches.
- **Light and dark.** Every component needs both. The theme menu in the header offers light, dark and system.
- **Phone first.** Check every new page at 390 px wide. The sidebar becomes a slide-out menu there.
- **Reuse before you build.** Look in `components/` before you write a new table, dialog or empty state. The dashboard header, sidebar and footer are shared by all roles.

<br>

<div align="center">
<a href="https://www.hntech.in/"><img src="../.github/assets/readme/hn-tech.svg" alt="Designed and developed by HN Tech" width="100%"></a>
</div>
