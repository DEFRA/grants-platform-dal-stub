# grants-platform-dal-stub

A stub of the FCP Data Access Layer (DAL, [DEFRA/fcp-dal-api](https://github.com/DEFRA/fcp-dal-api))
that serves the DAL's own GraphQL schema from a small set of **synthetic** fixtures. Consumers
talk to it exactly as they talk to the real DAL, so switching between the two is a change of
endpoint, not of code.

> **Synthetic data only.** Every CRN, SBI, name, address, phone number and email in this
> repository is made up, and must stay that way. `npm run check:fixtures` and the server's own
> fixture loader reject any identifier outside the reserved synthetic ranges; do not widen those
> ranges to make a test pass. If an environment must sign in with identifiers the stub does not
> know, use the [identifier mapping](#identifier-mapping) instead of adding them here.

- [Design](#design)
- [Running it](#running-it)
- [Consuming it](#consuming-it)
- [Fixture data](#fixture-data)
  - [Synthetic identifier ranges](#synthetic-identifier-ranges)
  - [Adding or changing fixtures](#adding-or-changing-fixtures)
  - [Test personas](#test-personas)
- [Identifier mapping](#identifier-mapping)
- [Keeping the schema in step with the real DAL](#keeping-the-schema-in-step-with-the-real-dal)
- [Development](#development)
- [Licence](#licence)

## Design

- **It executes the real DAL schema.** The GraphQL type definitions are verbatim copies from
  `fcp-dal-api`, checked against upstream on every pull request. Identifiers are read from the
  query, exactly as the real DAL reads them, and only the requested fields are returned.
- **One endpoint, `POST /graphql`**, the same path as the real DAL, for every consumer.
- **DAL-shaped errors**: an unknown or malformed identifier is reported in `errors[]` with
  `extensions.code` and a matching HTTP status, as the real DAL reports it.
- **Fixtures stored in the shape of the DAL types** (`Business`, `Customer`) plus a relationship
  document per business–customer pair, so each fact lives in one place.
- **No authentication.** Consumers disable their service-to-service token when pointing at the
  stub.

## Running it

Requires Node.js `>= v26` (`nvm use` picks the pinned version).

```bash
npm install
npm run dev          # http://localhost:3008/graphql
```

Or with Docker Compose, which exposes it on port 3008:

```bash
docker compose up --build -d   # http://localhost:3008/graphql
```

| Endpoint        | Description                               |
| --------------- | ----------------------------------------- |
| `GET /health`   | Health check                              |
| `POST /graphql` | The DAL schema. Introspection is enabled. |

| Environment variable | Default  | Purpose                                                                    |
| -------------------- | -------- | -------------------------------------------------------------------------- |
| `PORT`               | `3008`   | Port to listen on; the port consumers' local stacks expect the DAL stub on |
| `DATA_PATH`          | `./data` | Directory holding the fixture collections                                  |
| `CRN_MAP`            | empty    | Real-to-synthetic CRN map, see [below](#identifier-mapping)                |
| `SBI_MAP`            | empty    | Real-to-synthetic SBI map, see [below](#identifier-mapping)                |

## Consuming it

Point the DAL endpoint of the consuming service at `http://<host>:<port>/graphql` and
disable the service's Entra authentication for that environment. The stub accepts and
ignores `Authorization`, `x-forwarded-authorization`, `gateway-type` and `email` headers.

The stub answers any query that the vendored schema supports, including everything
its current consumers send. Behaviour that mirrors the real DAL:

- Unknown SBI or CRN: `errors[0].extensions.code === "NOT FOUND"` with HTTP 404 and
  `data.business` / `data.customer` set to `null`.
- Malformed SBI or CRN (wrong length, or a leading zero): `errors[0].extensions.code === "BAD_USER_INPUT"`
  with HTTP 200 and the message `variable 'sbi' must match pattern ^[1-9][0-9]{8}$`, as the
  DAL's `@validateVariable` directive answers from inside the resolver.
- `business.customer(crn)` for a CRN not associated with the business: `NOT FOUND`.
- `customer.business(sbi)` for an SBI not associated with the customer: `null`, no error.
- `land.parcels(date)`: the `date` argument is accepted and ignored.
- `land.parcel` / `parcelCovers` / `parcelLandUses` for an unknown parcel: `NOT FOUND`.
- `permissionGroups`: the DAL's own reference data, vendored verbatim.

Not implemented (not in the vendored schema): mutations, search, payments, bank accounts,
reference data, internal users.

## Fixture data

Fixtures live under `data/` as one JSON document per record. The server loads them into
memory on start-up and refuses to start if any document is invalid.

| Collection            | File name          | Content                                                                                                                                  |
| --------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `data/businesses/`    | `<sbi>.json`       | A DAL `Business`: `sbi`, `organisationId`, `info`, `land.parcels[]`, optional `countyParishHoldings[]`, `agreements[]`, `applications[]` |
| `data/customers/`     | `<crn>.json`       | A DAL `Customer`: `crn`, `personId`, `info`                                                                                              |
| `data/relationships/` | `<sbi>-<crn>.json` | Which customers can act for which business: `sbi`, `crn`, `role`, `permissionGroups[]`                                                   |

`business.customers`, `customer.businesses` and the `permissionGroups` seen from either
side are all derived from the relationship documents, and `CustomerBusiness.name` always
comes from the business document, so there is a single source of truth for each fact.
Relationship documents may also carry `messages[]` for `customer.businesses[].messages`.

**Every query in the schema is answerable.** A test generates a selection of every field
reachable from `Business` and `Customer` from the schema itself and fails if the primary
persona (`9000000001` / `800000001`) returns an error, so a field added upstream cannot break
a consumer. The fixtures populate the fields consumers use: business name, reference, VAT,
type, legal status, registration numbers, contact details and address; land parcels
(`sheetId`/`parcelId`); county parish holding numbers; agreements with payment schedules;
customer name, contact details and address; and the per-business role and permission groups.
Everything else (land covers and uses, applications, messages, authentication questions and
so on) resolves to `null` or an empty list, as the real DAL does for a record without that
data, and can be added to a fixture when a scenario needs it. `business.permittedFunctions` answers the DAL's documented function names (`viewBusinessDetails`,
`submitApplication` and so on) from the permission group level that grants each one, listed in
`src/data/permitted-functions.js`; a function is permitted when any customer of the business holds
that level, whereas the real DAL answers for the signed-in user only. Land parcels carry an `area`
in hectares, and `land.summary.totalArea` is `null` rather than `0` when any parcel has none.

### Synthetic identifier ranges

Defined once in `src/data/synthetic-ranges.js` and enforced by the loader, by
`npm run check:fixtures` and in CI.

| Kind     | Pattern                | Allowed values                                         |
| -------- | ---------------------- | ------------------------------------------------------ |
| CRN      | `9000000NNN`           | `9000000001` to `9000000999`                           |
| SBI      | `800000NNN`            | `800000001` to `800000999`                             |
| FRN      | `7000000NNN`           | `7000000001` to `7000000999`, NNN matching the SBI     |
| Postcode | `ZZ9 9AA` / `ZZ99 9AA` | `ZZ13 1ZZ` (valid format; Royal Mail has no `ZZ` area) |
| Mobile   | `07700 900NNN`         | `07700900101` (Ofcom range reserved for fiction)       |
| Landline | `01632 960NNN`         | `01632960101` (Ofcom range reserved for fiction)       |
| Email    | `*@example.test`       | `alice.carter+9000000001@example.test`                 |
| Surname  | `Test-` prefix         | `Test-Lockwood`                                        |
| Business | starts with `Test`     | `Test Alder Carr Farm`, `Test Estates Ltd`             |

Issued SBIs are 9 digits starting with `1`, and issued CRNs and FRNs are 10 digits starting
`1`. Synthetic SBIs start `8`, FRNs `70` and CRNs `90`, well away from the issued blocks, and every block above is
obviously sequential. FRNs have no leading zero because the Payment Hub reads them as numbers. The loader
also rejects any 9- or 10-digit value elsewhere in a fixture that looks like an issued
identifier, any `postalCode`, `mobile` or `landline` outside those ranges, any email address
not at `example.test`, any business name not starting with `Test`, any surname without the `Test-`
prefix, and any relationship permission group whose id or level is not in the DAL's
`permission-groups.json`, so a real address or a typo in a persona's permissions fails
`npm run check:fixtures` rather than surfacing in a journey.

### Adding or changing fixtures

1. Pick unused identifiers inside the ranges above.
2. Add `data/businesses/<sbi>.json` and/or `data/customers/<crn>.json`, and a
   `data/relationships/<sbi>-<crn>.json` linking them with the permission groups the
   scenario needs (ids and levels are checked against `src/data/static/permission-groups.json`).
3. Use contact details from the table above: valid in format, so consumers' validation
   accepts them, but from ranges that are unallocated or reserved for fiction. The loader
   insists on them. Follow the existing fixtures for the rest (`Test Lane`, `Testshire`,
   `9000000NNNNN` UPRNs); business names start with `Test` and surnames with `Test-`, so
   every name is visibly made up. Never copy an address from another data set, however
   anonymised it looks.
4. Run `npm run check:fixtures && npm test`.
5. If the persona should be able to sign in locally, add the same CRN, SBI and names to
   the identity stub's users file in your consumer's local setup (for
   [fcp-defra-id-stub](https://github.com/DEFRA/fcp-defra-id-stub), the file mounted as
   `AUTH_OVERRIDE_FILE`). The two stubs must agree, or sign-in succeeds and the first
   DAL call returns `NOT FOUND`.

Land parcel references (`sheetId`/`parcelId`) must match parcels seeded in the land service
used alongside the stub for land journeys to work end to end. The fixtures use parcels from
land-grants-api's `src/land-data/land_parcels/parcels.csv` and `test_parcels.csv`, the files that seed its local
`land-grants-postgres-seeded` image, with `area` (hectares) taken from the same file, so
they draw on the map and come back from the land service with covers and available actions.

### Test personas

The data set is deliberately tiny: five customers across three businesses, every one of
them obviously fake. Add more only when a scenario genuinely needs it.

| CRN          | Name                   | SBI                                                                      | Permissions                                                             | Notes                                             |
| ------------ | ---------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------- |
| `9000000001` | Florence Test-Lockwood | `800000001` Test Alder Carr Farm                                         | Every group at its highest level (`BUSINESS_DETAILS` `FULL_PERMISSION`) | Happy path. Two signed SFI agreements, 10 parcels |
| `9000000002` | Arthur Test-Lockwood   | `800000001`                                                              | CS applications and agreements `AMEND`, `BUSINESS_DETAILS` `AMEND`      |                                                   |
| `9000000003` | Phoebe Test-Lockwood   | `800000001`                                                              | CS applications and agreements `VIEW`, `BUSINESS_DETAILS` `VIEW`        |                                                   |
| `9000000004` | Hugo Test-Lockwood     | `800000001`                                                              | No permission groups                                                    |                                                   |
| `9000000005` | Matilda Test-Stanhope  | `800000002` Test Bracken Edge Farm, `800000003` Test Clover Lea Farm Ltd | Full on Test Bracken Edge Farm, `VIEW` only on Clover Lea               | Multi-business customer; neither has agreements   |

The personas `9000000006` to `9000000036` (businesses `800000004` to `800000027`), except `9000000034`, belong to the grants-ui acceptance suite. Each carries exactly the parcels, permission groups and agreements its scenarios depend on and nothing else. Scenarios on different grants share a persona, since application state, locks and audit events are keyed per grant; scenarios on the same grant never share an SBI, because each wipes its SBI's state for that grant and the suite runs in parallel. Treat them as owned by that suite and add new scenarios on new identifiers.

The persona `9000000034` (business `800000025`) holds five parcels and five agreements.

The persona `9000000041` Wilhelmina Test-Ashdown (business `800000032` Test Hawthorn Gill Farm) also belongs to the grants-ui acceptance suite, for the land parcel text list and its pagination. It has CS applications and agreements `SUBMIT` and no agreements. It holds 45 parcels, enough for three pages of 20, listed out of reference order so list sorting is tested. The scenario checks every parcel and area on each page, so adding, removing or changing a parcel breaks it. `NY1215 1016` (SSSI and HEFER) and `SD5349 3815` (SSSI, pond action) carry the requirements it checks, and `SD6251 8952` (SSSI) is the parcel it selects on page 2.

The persona `9000000043` Ignatius Test-Kenworthy (business `800000033` Test Meadowsweet Farm) also belongs to the grants-ui acceptance suite, for the shutter page. It holds CS applications `SUBMIT`, no parcels and no agreements.

The persona `9000000044` Cornelius Test-Fitzwarren (business `800000034` Test Wychwood Grange) also belongs to the grants-ui acceptance suite, for calling external APIs from a journey. It holds CS applications `SUBMIT`, no parcels and no agreements.

The personas `9000000037` to `9000000040` are targets for the [identifier mapping](#identifier-mapping), one customer per business, each with CS applications and agreements `SUBMIT`:

| CRN          | Name                      | SBI                                   | Extra permissions                    | Notes                                           |
| ------------ | ------------------------- | ------------------------------------- | ------------------------------------ | ----------------------------------------------- |
| `9000000037` | Harriet Test-Pemberton    | `800000028` Test Larkspur Meadow Farm | `BUSINESS_DETAILS` `FULL_PERMISSION` | 8 parcels, three without an area; no agreements |
| `9000000038` | Desmond Test-Whitcombe    | `800000029` Test Rowan Brook Farm     |                                      | 48 parcels; no agreements                       |
| `9000000039` | Leonora Test-Fairweather  | `800000030` Test Bramble Hollow Farm  |                                      | 51 parcels; two signed agreements (`CLIG3`)     |
| `9000000040` | Cuthbert Test-Ravenscroft | `800000031` Test Juniper Ridge Farm   |                                      | 84 parcels; no agreements                       |

The personas `9000000101` to `9000000200` (Perf Test-Perf101 to Perf Test-Perf200) belong to the
[grants-ui-performance-tests](https://github.com/DEFRA/grants-ui-performance-tests) woodland
journey. Each has its own business, `800000101` to `800000200` (Test Perf Farm 101 to Test Perf
Farm 200), with matching last three digits, so concurrent virtual users never share application
state. Every one holds the same three parcels as `800000011` (`SD6351 8781`, `SD6352 8774`,
`SD6252 7537`), CS applications and agreements `SUBMIT`, and no agreements. Don't use them for
other scenarios.

## Identifier mapping

Some environments sign users in with a Defra ID instance whose CRNs and SBIs are not in these
fixtures. For those environments, configure a mapping from those identifiers to synthetic ones
as secrets in the environment's CDP configuration. The sources are valid sign-in identifiers,
so keep them out of committed configuration files, and never put them in this repository:

```env
CRN_MAP=<crn>:9000000001,<crn>:9000000002
SBI_MAP=<sbi>:800000001,<sbi>:800000002
```

Incoming identifiers are translated to the synthetic ones before fixture lookup. In the
response, the object fetched by an identifier echoes it exactly as supplied (`business.sbi`
for `business(sbi:)`, `customer.business.sbi` for `customer.business(sbi:)`, and so on), so
a synthetic identifier asked for directly stays synthetic. Every other identifier field,
including the lists `customer.businesses[].sbi` and `business.customers[].crn`, is translated
back when exactly one source maps to it and returned as the synthetic value otherwise,
whatever else the query selected. Several sources may share one target, so several sign-ins
can use the same persona. Unmapped identifiers pass through unchanged. The server refuses to
start if a map entry's target is outside the synthetic ranges or has no fixture, or if its
source is itself synthetic; the error names the entry's position, never its values.

## Keeping the schema in step with the real DAL

Every `.gql` file under `src/graphql/schema/upstream/` and
`src/data/static/permission-groups.json` is a verbatim copy from `DEFRA/fcp-dal-api`;
see `src/graphql/schema/upstream/UPSTREAM.md` for what is and is not copied. The `Query`
type is authored in `src/graphql/schema/stub/query.gql` so the operations advertised are
exactly the ones implemented.

```bash
npm run schema:check   # exit 1 if the copies differ from the upstream commit recorded in UPSTREAM.md
npm run schema:sync    # overwrite the copies from fcp-dal-api main and record its commit, then review the diff
```

The check runs on every pull request as its own job. It compares the copies with the
upstream commit recorded in `UPSTREAM.md`, so it fails on a hand-edited copy, on a recorded
commit that is not on upstream `main`, on a file at that commit that is not classified in
`scripts/sync-upstream-schema.js`, or on a local file under `upstream/` that is not a
vendored copy. A newer upstream does not fail it. If the upstream repository cannot be read
the job passes with a warning annotation on the pull request, since the vendored copies are
still what the stub serves; the comparison resumes by itself once the repository is
readable again. `UPSTREAM_REPO`, `UPSTREAM_REF` and `UPSTREAM_SCHEMA_TOKEN` override the
repository, branch and token the scripts use.

The `Sync DAL Schema` workflow runs the sync every weekday morning, and on demand from the
Actions tab. When a vendored file has changed upstream it opens a pull request from a new
`chore/sync-dal-schema-*` branch, announces it in Slack and runs the pull request checks
on it, reported as a single `Schema sync validation` status. Review the diff and push
resolvers for any new fields the consumers need to that branch; a later sync is added to
the open pull request as another commit, and the pull request is closed if upstream goes
back to what `main` already has. The run fails, and alerts Slack, when upstream is
unreadable or has a new, renamed or removed file that needs classifying by hand.

## Development

```bash
npm run dev            # watch mode
npm test               # vitest with coverage
npm run lint
npm run format
npm run check:fixtures # synthetic data guardrail (same validation the server runs at startup)
```

The pre-commit hook (`npm run git:pre-commit-hook`) runs the security audit, formatting,
lint, the fixture check and the tests.

### Docker

```bash
docker build --target development --tag grants-platform-dal-stub:development .
docker run -p 3008:3008 grants-platform-dal-stub:development

docker build --tag grants-platform-dal-stub .
docker run -p 3008:3008 grants-platform-dal-stub
```

### Continuous integration

Every pull request runs the lock-file check, format/lint/tests, the fixture check, the
upstream schema check, a production image build and smoke test, a Snyk scan and a
SonarCloud scan (`.github/workflows/check-pull-request.yml`). Pushes to `main` build
and publish the image through the CDP build action and upload coverage to SonarCloud. A
failed publish, or a failed SonarCloud quality gate on `main`, is posted to Slack by
`notify-slack-on-failure.yml`, which reuses the workflow in
[grants-ui](https://github.com/DEFRA/grants-ui).

Actions are pinned to commit SHAs; Dependabot (`.github/dependabot.yml`) opens a grouped
weekly PR for npm dependencies and for action updates. The DEFRA build action is pinned to
a `main` commit, so bump it by hand when the platform team announces a change.

Repository secrets the workflows need: `SNYK_TOKEN`, `SONAR_TOKEN` (project
`DEFRA_grants-platform-dal-stub`, see `sonar-project.properties`) and `SLACK_WEBHOOK_URL`.

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government license v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of His Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.
