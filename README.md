# RareLink

RareLink is an academic demonstration of decentralized rare disease detection using federated learning. Three independent hospital processes hold fictional case records and run inference locally. A fourth process coordinates training and reports synthetic holdout results.

## Project layout

- `frontend/` contains the HTML page templates and CSS.
- `backend/` contains the Node.js services, federated model, checkpoint and verification scripts.
- The project root contains deployment configuration and the Windows launcher. Local databases live in `data/` unless `RARELINK_DATA` is set.

## Run on Windows

### Symptom prediction

Sign in to a doctor portal and open **Evaluate symptoms** (`/evaluate`). Enter age, symptoms and optional lab findings, then select **Predict disease (demo)**. No diagnosis label is required and prediction does not save a case. Results show a simulated match or Inconclusive, ranked scores for all four model classes, the checkpoint version, and whether a cached model was used.

The existing multiclass logistic regression model starts with five sample-weighted FedAvg rounds on synthetic cases from three hospitals. Coordinator training rounds update the model using each participating hospital's local labeled fictional cases. Scores are not calibrated clinical probabilities. Only cystic fibrosis, Duchenne muscular dystrophy, sickle cell disease, and a none-of-these class are supported; this is not a general disease diagnosis model.

Open PowerShell and run these commands from the project folder. Node.js 24 was already available on the verification PC. If a separate PowerShell session cannot find it, install the official [Node.js 24 Windows distribution](https://nodejs.org/en/download), reopen PowerShell, and run the commands again. There are no npm dependencies.

~~~powershell
Set-Location 'C:\Users\HP\Documents\Codex\2026-12-11\files-pasted-by-the-user-act\outputs\RareLink'
node --version
powershell -NoProfile -ExecutionPolicy Bypass -File .\Start-RareLink.ps1
~~~

Use Ctrl+C in the launch window to stop all RareLink services. Rerun the last command to restart. Databases and the current model are stored under data\. Sessions expire on restart. No environment variables are required for local mode. Optionally set $env:RARELINK_DATA to an absolute path before startup to choose another data directory.

| Portal | URL | Local accounts |
|---|---|---|
| Federation Coordinator | [localhost:8100](http://127.0.0.1:8100/) | admin / admin-demo |
| Cedar Grove Hospital | [localhost:8101](http://127.0.0.1:8101/) | doctor1 / doctor1-demo or doctor2 / doctor2-demo |
| Lakeside Medical Center | [localhost:8102](http://127.0.0.1:8102/) | doctor1 / doctor1-demo or doctor2 / doctor2-demo |
| Sunrise Children's Hospital | [localhost:8103](http://127.0.0.1:8103/) | doctor1 / doctor1-demo or doctor2 / doctor2-demo |

Each username belongs to its own portal database. The repeated local passwords make the demo easier to present. Hosted deployments require separately generated passwords. Accounts are stored as salted scrypt hashes. **Local cases** shows cases saved at the signed-in doctor's hospital.

After signing in, open **Profile** to see your username, role, and portal. You can save a display name for your own profile. It stays in that portal's database and does not appear in the public case library.

Open **Local cases** and select a **Case #** link for its read-only findings, recorded outcome, and any review flags. Bookmark the link in your browser to revisit it after signing in to the same hospital. The link remains available while the case is active.

Open **Case references** from any portal to browse fictional cases saved by doctors at participating hospitals. Signed-out visitors land on this library and can open a case without an account. Shared references show the source hospital, findings, recorded outcome, and review flags. The source hospital serves this read-only view using a separate private service key. Doctor identities and generated seed cases are excluded. A deleted case is unavailable immediately, and an offline hospital is marked unavailable. Sign in with a hospital doctor account to add cases, evaluate findings, report a local case, or delete your own case.

Use the header search to find cases by hospital, recorded condition, or case number. Use the **Hospital**, **Outcome**, and **Sort by** controls to refine the results. Larger result sets are split into pages. Signed-in users can open a reference and select **Save to my list**. A personal **Saved cases** page lets them revisit or remove bookmarks without changing the originating hospital's case.

## Shared dashboard and registration

- Signed-out visitors see **Sign in** and **Register hospital** together. **Register hospital** opens a dedicated coordinator form. Provide the hospital name, institutional phone and email, street address, city, country, department or specialty, and administrative contact. Region, postal code, and website are optional. On Windows, the applicant also sets and confirms the initial **doctor1** password. Submitted requests remain private and cannot sign in until an administrator approves them and the new service starts.
- To review applications, sign in as an administrator and select **Review hospital requests** under **Registration**. Approve or reject each request. After approval on Windows, restart the launcher and use the corresponding **Open portal** link on the dashboard.
- Select **Register doctor**, choose a hospital, and submit your name, work email, username, and password. A department is optional. The hospital's existing **doctor1** account reviews the application under **Doctor requests**. Once approved, the applicant signs in at that hospital with the username and password they chose. A service restart is unnecessary for approved doctor accounts.
- If you reach the coordinator sign-in page with a doctor account, select **Doctor sign-in · Choose hospital**. Usernames are case-insensitive and ignore spaces at the start or end. Enter passwords exactly as you set them.
- If your hospital is missing, choose **My hospital isn’t listed** to submit your doctor details and the hospital details in one request. The coordinator administrator reviews it under **Review hospital requests**. On Windows, restart the launcher after approval and open the new hospital's portal. Sign in as **doctor1** with the password you chose. Your name, work email, and optional department appear in your private profile.
- A doctor whose hospital is not listed can choose **Register independently**. The [Independent Doctor Workspace](http://127.0.0.1:8104/login) is available as soon as registration is complete. Signed-in users can save and delete their own private fictional cases and evaluate them with the federation's current model. The workspace receives the model for inference. It does not share independent cases with the public library or participate in federated training.

- At [the coordinator](http://127.0.0.1:8100/), the administrator and registered viewers can see recent fictional cases on the dashboard and open the full **Case references** directory. Viewers have read-only access to cases, model metrics, and round history.
- Sign in as the administrator to use **Register a viewer**. Share the new username and initial password with the viewer. They sign in at the same coordinator URL. Only administrators create viewer accounts, approve hospitals, and run federated rounds.
- Use **Register a hospital** to enter a hospital name and initial password for its local **doctor1** account. Restart the Windows launcher to start its separate portal and database, then use the **Open portal** link on the coordinator dashboard. It starts with zero training cases and joins the next round after it has a saved labeled case. The first additional portal uses port 8301. The launcher supports up to 15 additional local hospitals.
- Expand **Contact details** during registration to enter the institution's phone, email, address, website, department, and administrative contact name. Administrators can edit these details for any hospital in the coordinator's **Hospital directory**. Signed-in coordinator viewers can read institutional contacts. The administrative contact name is shown only to administrators.
- Under Docker hosting, registration records a pending hospital request. The provided Compose deployment provisions the original three hospital services. Additional hosted onboarding needs a deployment configuration change.
- A doctor can select **Evaluate fictional case** on a form or **Evaluate saved fictional case** on a local case reference. Both use local inference and the same shared feature schema. The recorded outcome is used for supervised training and kept separate from the prediction inputs.
- To start from symptoms without choosing a disease, open **Evaluate symptoms** in a doctor portal and enter any known fictional findings. The form evaluates locally with the available federated checkpoint and does not save the inputs.

To add a case, open **Local cases → Add case**, fill in a fictional profile and select a known outcome, then choose **Save labeled case**. To remove a case you saved, open **Local cases → Delete → Confirm delete** in that case's row. Deleted rows remain in the local database for audit, disappear from the portal, and are excluded from future training rounds. Existing checkpoints still reflect earlier training.

To flag a case saved by another doctor at your hospital, choose **Report**, select a reason, and submit. Each doctor can submit one report per case. The case gains a **Flagged for review** label and the reasons appear on the local cases page. Reporter identities are stored locally and hidden in the portal. A report does not change the case or remove it from training.

## Two-minute presentation

1. **0:00–0:25** Sign in to Cedar Grove. Show the three forms and open cystic fibrosis. Point out that Known Outcome starts blank.
2. **0:25–0:50** Evaluate the form with all observations unknown to show **Inconclusive**. For a simulated match, enter age 8 and set cough, poor weight gain, and elevated sweat chloride to Present. Under Additional findings, set weakness, Gowers sign, severe pain, anemia, and hand or foot swelling to Absent and CK to Not measured. Evaluate again.
3. **0:50–1:15** Choose **Cystic fibrosis** as the known outcome and save the *fictional* case. Show Cedar's local count go up by one. Open the Lakeside portal to show that its count did not change.
4. **1:15–2:00** Sign in to the coordinator. Show the three hospital counts and evaluate the synthetic precision, recall, and F1 table. Run a round and show the version and sample totals in history. Explain that the coordinator received weights, sample counts, and round metadata. A new evaluation at Cedar uses the updated local model.

## Model and evaluation

- The shared schema validates age and categorical findings on the server. Omitted findings become Unknown. Lab fields record whether the named finding is Present or Absent, Unknown, or Not measured. The app uses no numeric lab values or clinical thresholds.
- Age is scaled by 40 with a separate missing-age indicator. Each finding has indicators for Present, Absent, and Not measured, with Unknown represented by zeros. Neither the form route nor the selected outcome enters the feature vector. The outcome is the supervised target when training.
- Each hospital starts from the same global weights and takes eight passes of softmax logistic regression over its own records. The coordinator accepts one response per configured hospital, scoped to the current version and round challenge. FedAvg weights contributions by local sample count. A transactional SQLite commit records the checkpoint and history together. The round can complete with two hospitals. With fewer than two valid participants, the current model stays in place.
- The bundled demo checkpoint is version 0 and was generated by five FedAvg rounds with 144, 192, and 240 synthetic cases respectively. Each hospital's data were generated with a distinct fixed seed and different missingness and overlap rates. Round 1 in the dashboard is the first user-triggered round. To reproduce the bundled file and print the measured scores, run node backend/build-checkpoint.mjs.
- The holdout contains 400 separately generated examples from another seed and distribution, with 100 per class. These examples never enter a hospital's training database. An inconclusive prediction contributes a false negative if the true class is a target disease. The fourth class and uncertain profiles are presented as Inconclusive. The match gate requires at least two observed findings, at least two present findings associated with the winning disease, a score of at least 0.68, and a lead of at least 0.25 over the second-ranked class. These are demo rules.
- The two splits use the same synthetic generator design, so measured scores reflect that design. They do not estimate clinical performance, prevalence, or a patient's risk. Use fictional records only. FedAvg limits raw-record movement, while model updates can still leak information and the single host can access every volume. The demo uses neither differential privacy nor secure aggregation.

### Measured bundled checkpoint

| Disease | Holdout support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| Cystic fibrosis | 100 | 84.6% | 55.0% | 66.7% |
| Duchenne muscular dystrophy | 100 | 89.3% | 50.0% | 64.1% |
| Sickle cell disease | 100 | 87.7% | 50.0% | 63.7% |

## Dataset provenance

The public reports and study documentation informed the source review. Only seeded synthetic records were used for model fitting and scoring. No patient-level records were downloaded. The candidate cohorts do not supply a common, verified matrix of the requested findings and comparable target and control labels.

| Candidate | Contents and fit | Access and reuse |
|---|---|---|
| Cystic Fibrosis Foundation Patient Registry | Diagnosis forms include presentation and sweat chloride. The registry follows people with CF and cannot by itself provide comparable DMD, sickle cell disease, and negative examples. [Registry manual](https://www.cff.org/media/26556/download) | Public documentation and summaries are available. Patient-level access requires a proposal, approvals, confidentiality terms, and an eligible team. The Foundation says undergraduate projects are ineligible. No open patient-level reuse license was found. [Data request policy](https://www.cff.org/researchers/patient-registry-data-requests) |
| CDC MD STARnet | Public tables summarize selected Duchenne/Becker surveillance cases. Published analyses cover onset, CK testing and other diagnostic milestones. Aggregate counts cannot be joined as independent labeled profiles. [Public data summary](https://www.cdc.gov/muscular-dystrophy/research/summary.html) | The cited time-to-diagnosis study says the underlying records are not public. No open row-level reuse license was found. [Study data availability statement](https://stacks.cdc.gov/view/cdc/119641/cdc_119641_DS1.pdf) |
| NHLBI Cooperative Study of Sickle Cell Disease | Participants underwent baseline demographic, history, lab and clinical assessments. The study and registry populations have different inclusion criteria and measurements. They do not provide a harmonized three-disease dataset with comparable controls. [CSSCD study and data dictionaries](https://biolincc.nhlbi.nih.gov/studies/csscd/) | Documentation is public. Eligible institutional investigators request data with ethics documentation and sign a time-limited Research Materials Distribution Agreement. No open patient-level data license was found. [BioLINCC access terms](https://biolincc.nhlbi.nih.gov/faq/) |
| CDC Sickle Cell Data Collection program | Public surveillance analysis covers case identification, demographics, utilization and complications. The published tables are aggregate and cannot supply complete row-level findings and controls. [CDC surveillance report](https://www.cdc.gov/mmwr/volumes/71/ss/ss7109a1.htm) | Public report reviewed. No openly licensed row-level release with the required fields was identified. |

The feature vocabulary follows the Foundation's CF symptom and sweat-test pages, the international DMD care considerations and MDA diagnostic summary, and the CDC's pages on pain, hand-foot swelling, and anemia. Age records the fictional person's age at assessment and is optional. The publications do not supply the generator probabilities. [CF symptoms](https://www.cff.org/intro-cf/about-cystic-fibrosis), [sweat test](https://www.cff.org/medical-professionals/sweat-test-clinical-care-guidelines), [DMD care considerations](https://www.mda.org/sites/default/files/Duchenne_CareConsiderations_2018_Part1.pdf), [CDC pain](https://www.cdc.gov/sickle-cell/complications/pain.html), [CDC swelling](https://www.cdc.gov/sickle-cell/complications/dactylitis-hand-foot-syndrome.html), [CDC anemia](https://www.cdc.gov/sickle-cell/data/index.html).

## Windows verification

Run node backend/verify.mjs from the project folder. It starts temporary services on separate localhost ports with isolated databases, tests the scenarios below, then removes only its temporary data.

- All four HTTP services responded. The tests signed in as the administrator and individual doctors across the three hospitals.
- All nine hospital/form combinations loaded. Foreign portal sessions, an unauthenticated federation request, and an invalid CSRF token were rejected.
- Empty findings produced Inconclusive. The same strong profile returned the same match on all three pages despite a different selected outcome. Evaluation created no training entry. Invalid age and missing outcomes were rejected. A valid case was saved locally with its independently selected outcome.
- A three-hospital round completed on 577 records, and the hospital switched to model v1. Parallel triggers produced one round. With one hospital offline a two-hospital round committed on 337 records. With two offline the round was skipped. A stale request was rejected.
- The hospital evaluated with its cached model while the coordinator was offline. After restart, the saved case and global checkpoint survived, and old sessions required sign-in again.

## Publish the synthetic demo

The deployment configuration targets one [DigitalOcean Basic Droplet](https://www.digitalocean.com/pricing/droplets) with Docker Compose. The 2 GiB plan was listed at **US$12/month** before taxes, optional backups, or domain costs. It runs Caddy, the coordinator, three hospital services, and the independent doctor workspace. Only Caddy publishes ports 80 and 443. The five HTTPS portal hostnames expose the fictional case library, sign-in screens, stylesheet, and service health responses. Case entry, prediction, local case actions, and the coordinator dashboard require the appropriate login. Federation ports 8200–8203 and the application storage volumes stay behind the Docker network. TCP 22 is for host management and should be restricted to your IP. Caddy automatically obtains certificates when the names resolve publicly and the gateway is reachable.

Requires approved cloud billing, a Docker-enabled host, and five DNS names under a domain you control. No hosting credentials or approved target were available for this build, so Docker hosting and public HTTPS remain unverified.

1. Provision the Droplet with an SSH key and a Docker-enabled Ubuntu image. Configure the firewall to permit TCP 80/443 from the internet and TCP 22 from your IP. Point the five DNS A records at the Droplet IP. Do not add AAAA records unless IPv6 is configured.
2. Copy the deployment files and application source to a new RareLink folder on the server. Do not copy existing SQLite files or your laptop's data directory.

~~~powershell
# Run from the Windows RareLink folder after replacing the address.
$server = 'root@YOUR_DROPLET_IP'
ssh $server 'mkdir -p ~/rarelink'
scp -r Dockerfile .dockerignore .env.example compose.yaml Caddyfile backend frontend ('{0}:~/rarelink/' -f $server)
ssh $server
~~~

3. Generate different hosted credentials on the server. This example generates secrets without printing their values. Enter your real fully qualified DNS names for the five HOST values with a text editor. Treat the file as private and share portal passwords using a secure channel.

~~~bash
cd ~/rarelink
umask 077
cp .env.example .env
while IFS='=' read -r key value; do
  case "$key" in
    *_PASSWORD|FED_*_KEY|CASE_REFERENCE_KEY|INDEPENDENT_MODEL_KEY)
      secret=$(openssl rand -hex 24)
      sed -i "s/^$key=.*/$key=$secret/" .env
      ;;
  esac
done < .env.example
nano .env
docker compose config --quiet
docker compose up -d --build
docker compose ps
~~~

4. Open all five HTTPS hostnames. Register an independent doctor and sign in to the other portals with their assigned accounts, evaluate a fictional profile, then run a coordinator round and confirm three participants and a new version. Evaluate again at a hospital and check the new model version. From outside the Droplet, check that the federation ports are unreachable. The hosted demo starts on fresh volumes with version 0 and the bundled synthetic seeds.
5. Use docker compose stop to pause the services and docker compose up -d to restart them with their volumes.
