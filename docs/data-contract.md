# Data contract v1.0 — FHIR R4 → dashboard

Source of truth for types: [`src/fhir/contract.d.ts`](../src/fhir/contract.d.ts).
The UI consumes `DashboardData` only; raw FHIR never reaches components.

## Field-to-FHIR-path mapping

| Contract field | FHIR source | Rule |
|---|---|---|
| `patient.displayName` | `Patient.name[use=official]` → `usual` → first | `text`, else `given + family`. Maiden/other names dropped. |
| `patient.birthDate` | `Patient.birthDate` | Full `YYYY-MM-DD` only; partial dates → `ageYears: null`. |
| `patient.ageYears` | derived | Whole years in UTC at retrieval time. |
| `patient.gender` | `Patient.gender` | Unknown values → `"unknown"`. |
| `series.hba1c` | `Observation` LOINC **4548-4**, `valueQuantity` `%` | Rounded to 1 dp; raw kept in `rawValue`. |
| `series.glucose` | `Observation` LOINC **2339-0**, `mg/dL` | Rounded to 0 dp. |
| `series.bmi` | `Observation` LOINC **39156-5**, `kg/m2` | Rounded to 1 dp. |
| `series.systolic` / `diastolic` | BP panel **85354-9** or **55284-4** → `component` **8480-6** / **8462-4**, `mm[Hg]` | Rounded to 0 dp. The SMART sandbox (Synthea) only uses 55284-4. |
| `MeasurePoint.effective` | `effectiveDateTime` → `effectivePeriod.start` | Required; missing → unsupported. |
| `activeMedications[]` | `MedicationRequest` (`status=active`) | Name: `medicationCodeableConcept.text` → `coding.display` → included `Medication.code`. |
| `recentEncounters[]` | `Encounter`, `_sort=-date`, first 5 | `type[0].text`, `class.code`, `period`, `status`. |
| `*.provenance` | resource type + `id` + server base URL | Shown in the evidence dialog. No query strings or tokens. |

## Retrieval

- Read-only `GET` with `Accept: application/fhir+json`; bearer token only after SMART authorization.
- Observations: `patient=<id>&code=http://loinc.org|<code>&_sort=date&_count=50`, following Bundle `next` links (cap 20 pages). If the cap is hit, an `unsupported` entry says the result was truncated. Nothing is dropped silently.
- Series are sorted by `effective`, then by `id`. Repeated identical values on different dates are kept (real repeat tests). The same resource id is never counted twice.

## Data minimization

Not part of the contract and never stored: `Patient.identifier` (MRN, SSN, driver's license, passport), `address`, `telecom`, non-official names, and free-text notes. A unit test fails if any of these appear in `PatientSummary`.

## Unsupported data

An Observation is reported in `unsupported[]` (with provenance and a reason) instead of being shown if it has:
a code outside the dictionary, a unit outside the allowed list (for example HbA1c in `mmol/mol`), no numeric value, no effective date, or status `entered-in-error`, `cancelled`, `preliminary` or `registered`.

## Errors

`FhirError.kind` is one of `auth` (401/403), `http` (other non-2xx), `network`, or `shape` (non-Bundle or non-JSON). Messages contain the path only, never the query string or token. The UI maps these to its error state, and an empty `points` array maps to the empty state.
