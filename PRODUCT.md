# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Teams inside customer companies, with no single main user. Day to day, every role matters about the same:

- **Organization admin:** runs their company's team, roles, settings and billing.
- **Manager:** uploads and analyses data, builds dashboards, publishes and schedules reports, and invites analysts and viewers.
- **Analyst:** uploads and analyses data and builds dashboards and reports. Can delete only their own work.
- **Viewer:** reads and downloads datasets and reports, and asks the Copilot questions.

Users range from office staff who don't write formulas or SQL, to analysts, to managers who mostly read and decide. A screen must work for all of them.

There is also the **platform owner**, who runs the whole platform for many companies: companies, plans and invoices, AI providers, storage, backups and security.

## Product Purpose

People bring their spreadsheets and get clear answers they can act on: upload a file, see what is wrong with it, ask about it in plain English, and turn it into dashboards and reports for the rest of the company. Success means someone who is not a data expert can trust an answer and pass it on.

## Positioning

The product leads with two things:

1. **Plain English, with the working shown.** Anyone asks a question in ordinary words and gets an answer with a chart. They can always open how it was worked out (the query behind it), so the answer can be checked and trusted.
2. **It also lives inside Excel.** The Excel add-in works on the open workbook, and AI Excel builds finished workbooks from a dataset, so people keep working where they already are.

Also true, but not the lead: one owner runs many companies, each kept fully separate, and reports are reviewed and approved before they go out, with important actions logged.

## Operating Context

- Company-only B2B. There is no public sign-up: people join by invitation from their admin, or ask for access and wait for approval. No free trials or individual-user flows.
- Customers are big companies, or companies in one industry. The industry has not been decided.
- Files: CSV, TSV, Excel (.xlsx, .xls), JSON and Parquet. Large files upload in parts and are read in the background.
- Each file is profiled on arrival: column types, missing values, duplicates and a quality score.
- Work happens in workspaces inside each company. Reports go out as PDF, Excel or both, and can be emailed on a schedule.
- Microsoft Excel, through the add-in task pane.

## Capabilities and Constraints

- Five built-in roles. Custom roles start from manager, analyst or viewer and can only switch permissions off, never add them. The server checks permissions on every request; the interface only hides what a person can't use.
- One shared page per job for every role. Permissions decide which buttons a person sees.
- The AI runs on Groq or Google Gemini. The owner picks the provider and sees each company's token use.
- Plans are company licenses with fixed limits (people, storage, AI tokens, datasets, reports, dashboards). Changing plan means asking; there is no self-checkout.
- No setting may be shown unless the product actually uses it.
- Undecided: the target industry, and web search for the AI chat.

## Brand Commitments

- Name: Data Insight. Logo files are in `frontend/public/` (logo.svg, logo-dark.svg, icon.svg, logo.png, email-logo.png).
- Footer credit: "Designed & developed by HN Tech".
- Voice: plain, short, everyday English. Say what a thing is in words a non-expert knows (for example "Rows", not "Total Records"). No jargon, hype or filler.

## Evidence on Hand

- No real customers yet. Do not invent customer names, logos, quotes, testimonials, case studies or usage numbers.
- Every figure shown in the product must be real and come from the whole file or the database. There is a sample company for demos only.

## Product Principles

1. **Show the working.** An answer people can't check is not finished. Always give a way to see how a number was reached.
2. **Real or nothing.** No fake figures, scores, settings or proof. An honest empty state beats a filled-in lie.
3. **Meet people where they work.** In the browser and inside Excel, for staff, analysts and managers alike.
4. **Companies first.** Access by invitation, clear roles and separate data come before convenience.
5. **Plain words.** If a non-expert would ask what a label means, rename it.
