# SMART on FHIR Diabetes Monitoring Dashboard

![tests](https://github.com/fenganthony/group128-diabetes-dashboard/actions/workflows/test.yml/badge.svg)

Group 128 practicum project (Georgia Institute of Technology).
Team: Anthony Ferng (aferng3) and Hua-Rong Hsu (hhsu76). Mentor: Ross A. Raiff.

This is a read-only SMART on FHIR app for reviewing a patient's diabetes measures. It shows the measures over time, and every value on the page can be traced back to the FHIR resource it came from. It uses synthetic patients only. It does **not** diagnose disease or recommend treatment.

- **Live site:** https://fenganthony.github.io/group128-diabetes-dashboard/
- **SMART launch page:** https://fenganthony.github.io/group128-diabetes-dashboard/smart.html
- **Data contract:** [docs/data-contract.md](docs/data-contract.md)

## What it does

- Launches as a SMART app (EHR launch or standalone) against the public [SMART Health IT R4 sandbox](https://launch.smarthealthit.org/). It uses the authorization-code flow with PKCE, requests read-only scopes, and refuses to continue if any write scope is granted.
- Reads Patient, Observation, MedicationRequest and Encounter resources, follows Bundle paging, and turns everything into one typed data contract. Every value keeps its provenance (resource type, id, server).
- Recognizes only a small set of LOINC codes and units:

  | Measure | LOINC | Unit |
  |---|---|---|
  | HbA1c | 4548-4 | % |
  | Glucose | 2339-0 | mg/dL |
  | BMI | 39156-5 | kg/m2 |
  | Blood pressure panel | 85354-9 or 55284-4 (components 8480-6 / 8462-4) | mm[Hg] |

  Anything else is listed as unsupported, never guessed.
- The dashboard shows:
  - a patient header and four summary cards;
  - **HbA1c, glucose and blood-pressure trend charts**, each with a text-and-arrow indicator (blood pressure draws systolic as circles on a solid line and diastolic as squares on a dashed line);
  - one mentor-reviewed review cue (latest vs. previous HbA1c, direction only);
  - an evidence dialog showing the Observation IDs behind the HbA1c cue and behind every glucose and blood-pressure point;
  - a **data quality** panel: what is shown for each measure (LOINC code, unit, count, date range), what was left out and why, and whether every search was read to the end;
  - active medications and recent encounters;
  - loading, empty and error states;
  - an eight-step guided demo.
- If no SMART session is active, the dashboard loads a **recorded snapshot** of the same sandbox data, built by the same code, so the public site works without a login. A badge in the patient area always shows which source is in use.

## Using the app

### Quick review (no login)

1. Open the live site. The patient area shows **Recorded snapshot**.
2. Check the four summary cards and the HbA1c, glucose and blood-pressure trends.
3. Select **View source evidence** (HbA1c), **View glucose sources** or **View blood-pressure sources** to see dates, values, LOINC codes and Observation IDs.
4. Scroll to **Data quality** to see what is shown and what was left out.
5. Select **Start 2-minute guided demo** and step through all eight steps.

### Live SMART launch

1. Select **Connect SMART sandbox**, or open `smart.html` and select **Start standalone launch**.
2. The SMART Health IT launcher opens with the demo patient already selected (`9bf59715-246f-4ce2-85a6-58c1757f8d21`). If it shows a simulated login or a patient picker, accept the defaults. No real credentials are needed.
3. Approve read-only access. The dashboard reopens with the badge **Live · SMART sandbox**.
4. Select **Disconnect** to return to the snapshot.

## Running locally

Requires Node.js 18 or later. There are no npm dependencies.

```bash
git clone https://github.com/fenganthony/group128-diabetes-dashboard.git
cd group128-diabetes-dashboard
npm test                 # 32 offline tests on recorded sandbox responses
npm run e2e:sandbox      # live check: discovery, authorization, token exchange, retrieval
python3 -m http.server 8000   # then open http://localhost:8000/
```

Use a local web server, not `file://`: the snapshot is loaded with `fetch`. A SMART launch from `localhost` needs a redirect URI that the sandbox accepts. To test the live launch, use the deployed site.

GitHub Actions runs `npm test` on every push and pull request (Node 18, 20 and 22). See `.github/workflows/test.yml`.

## Deployment

GitHub Pages serves the repository root of `main`. `index.html` is the dashboard, and `smart.html` is the SMART launch and redirect endpoint. To refresh the recorded snapshot, run `node scripts/build-demo-snapshot.mjs`.

## Repository layout

| Path | Contents |
|---|---|
| `index.html`, `styles.css`, `app.js` | Dashboard page, styles, guided demo |
| `smart.html` | SMART launch / redirect page |
| `src/smart/` | SMART App Launch client (PKCE, state, scope checks) |
| `src/fhir/` | Data contract types, terminology dictionary, FHIR client, normalization |
| `src/ui/` | Rendering, chart geometry, review cue, series evidence, data quality summary |
| `data/demo-snapshot.json` | Recorded sandbox snapshot used without a login |
| `docs/data-contract.md` | Field-to-FHIR mapping, data minimization, errors |
| `test/` | Tests and recorded FHIR fixtures |
| `scripts/` | End-to-end sandbox check and snapshot builder |

## Scope and limitations

**In scope:** one synthetic patient, read-only access, constrained terminology, HbA1c, glucose and blood-pressure trends, data quality summary, evidence-linked review, medication and encounter context.

**Out of scope:** real clinical data, write-back, autonomous recommendations, and review rules that the mentor has not approved.

**Known limitations:**
- The public sandbox returns data without a token, so the tests cover the client's authorization flow but cannot show that a server rejects unauthorized requests.
- Synthea data has quirks, such as medication start dates in 1950; they are shown as recorded.
