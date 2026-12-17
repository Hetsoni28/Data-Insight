<div align="center">

<img src="../.github/assets/readme/header-excel-addin.svg" alt="Data Insight Excel add-in" width="100%">

</div>

<br>

A task pane inside Microsoft Excel. You sign in with your Data Insight account, link the workbook to one of your company's datasets, then ask questions or run quick actions without leaving Excel. For an overview of the whole project, see the [main README](../README.md).

## What it can do

| | |
|:--|:--|
| **Chat** | Ask about the open workbook in plain English. Answers are streamed as they are written. |
| **Analyze workbook** | A full report built from the dataset's real numbers |
| **Data quality scan** | Finds empty cells, highlights them and writes a short report |
| **Auto-clean** | Fills gaps, removes duplicate rows and trims spaces |
| **Analyze selection** | Explains the cells you have selected |
| **Charts and formulas** | Describe what you need, and the chart or formula is added to the sheet |
| **More** | Summarize a sheet, find anomalies, forecast a trend, sort values into categories |

The AI work happens in the [backend](../backend/README.md), under `/api/v1/excel-ai`. It needs the *Use AI Excel tools* permission. Organization admins, managers and analysts have it; viewers don't, and a custom role can switch it off.

## Run it

The backend must be running on `http://localhost:8000`.

```bash
npm install
npm start          # https://localhost:3001
```

Office add-ins only load over HTTPS. The first start creates a local development certificate and asks you to trust it.

Then load the add-in into Excel:

- **Excel on the web:** Home → Add-ins → More add-ins → Upload my add-in, then choose `manifest.xml`.
- **Excel for Windows:** share the `catalog` folder, add it as a trusted add-in catalog under File → Options → Trust Center → Trusted Add-in Catalogs, restart Excel, then find *Data Insight AI* under Add-ins → Shared folder.

## Build for production

```bash
npm run build      # writes dist/
```

Before you build:

- Point `BACKEND_URL` in `src/api/auth.ts` and `src/api/dataInsightApi.ts` to your live API.
- Change every `https://localhost:3001` in `manifest.xml` to the address where `dist/` will be hosted.

## Layout

```text
src/
├── taskpane/          the React app: sign-in, dataset picker, chat, quick actions, settings
├── excel/             everything that reads or writes the workbook: charts, formatting, formulas
└── api/               sign-in and calls to the Data Insight API
manifest.xml           tells Excel where the add-in lives
catalog/               a copy of the manifest for a shared-folder catalog
```

To unlink a workbook from its dataset, use **Unlink workbook** under the Settings tab of the task pane.

<br>

<div align="center">
<a href="https://www.hntech.in/"><img src="../.github/assets/readme/hn-tech.svg" alt="Designed and developed by HN Tech" width="100%"></a>
</div>
