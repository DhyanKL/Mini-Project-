# RareLink — Multi-hospital federated learning

## Start the demo on Windows

Install Node.js 22 or later if needed. Extract the ZIP and double-click START-RareLink.cmd, or run `node server.js` from the extracted folder. Keep the console open. Open these addresses in Chrome or Edge.

| Portal | Address | Individual accounts |
| --- | --- | --- |
| Coordinator | http://127.0.0.1:4100 | coordinator |
| Aster Teaching Hospital | http://127.0.0.1:4101 | asha, arun |
| Riverbank Medical Centre | http://127.0.0.1:4102 | meera, manoj |
| Cedar Regional Hospital | http://127.0.0.1:4103 | nisha, nikhil |

Each demo password follows the format `Demo-USERNAME-26!`. For example, Asha uses `asha` and `Demo-asha-26!`. The coordinator uses `coordinator` and `Demo-coordinator-26!`. Accounts are scoped to their hospital. You can open the different portals in separate tabs and stay logged into each. To show two doctor accounts at one hospital, use a private window for the second login.

## Target classes

Cystic fibrosis, Duchenne muscular dystrophy, sickle cell disease, and a background class for none of these conditions. The model learns from simulated rows built using the sourced feature associations in clinical-evidence.json. Each of the three disease labels has its own learned weight vector in the shared multiclass model. Unknown observations are separate from documented absence. Macro metrics average the three disease classes equally. The dashboard also shows precision, recall, F1 and validation case counts per condition.

## Dataset provenance and evaluation

The external data collected for this edition are the published disease-to-finding associations recorded in clinical-evidence.json. Each row has links to the applicable clinical references. Actual patient-level files are absent. The program creates 900 simulation rows on the three hospital nodes and evaluates on 800 separate simulation rows. The prevalence, per-feature sampling rates and missingness used by the generator are project assumptions. Results measure how well the classifier learns those assumptions.

A separately published synthetic dataset for the same conditions is SynthMD by Al-Dhamari, Abu Attieh and Prasser (2024). The published CSVs are available at https://github.com/iaBIH/synth-md and described at https://doi.org/10.1186/s13023-024-03254-2. The workspace could not download those CSVs. Their data were not used for this checkpoint.

The bundled checkpoint contains five completed FedAvg rounds. Regenerate it with node train-baseline.js. To demonstrate training from zero, start a new data folder with the RARELINK_FRESH=1 environment variable. The case explorer displays a simulation match or abstains for sparse or uncertain inputs. Its thresholds are demonstration settings. Clinical findings can overlap and require appropriate testing and interpretation.

## Presentation

1. Sign into Aster as Asha. Enter a fictional case with age, symptoms, family history, a screening lab flag and a known synthetic outcome. For example, use age 8, weakness Present, Gowers sign Present, CK Present, remaining fields Unknown, outcome Duchenne muscular dystrophy. Click **Save to hospital dataset**. Aster's count rises from 420 to 421.
2. Open Riverbank and sign in as Meera. Riverbank's count starts at 300 and is independent of Aster's entries.
3. Sign into the coordinator and click **Run five training rounds**. The coordinator distributes the latest global model to the three hospital services. Each hospital trains on its own records and returns model weights, sample count and the round version. The coordinator computes a sample-weighted average and displays metrics from 800 held-out synthetic examples.
4. On the coordinator, use the fictional case explorer and inspect the cited source for each input. Reload Aster's dashboard to show its last local training round. The local model checkpoint stays under that hospital's data folder.

## Architecture and deployment

The launcher runs four separate Node.js processes with independent local storage folders under data/. Doctors authenticate on the hospital service, which validates cases, saves them with the submitting doctor username locally, and trains a multiclass logistic regression model on demand. The coordinator only stores global weights, contributor counts and validation metrics. The network endpoint for training is authenticated with a separate random key per hospital in launcher mode. The global round is saved only after all three hospital updates succeed.

On separate demonstration machines, copy the project to each machine and start only the appropriate process using node server.js aster, node server.js river, node server.js cedar or node server.js coordinator. By default, each process binds to 127.0.0.1. For a separate-machine demo, use a private network and HTTPS through a reverse proxy. Set RARELINK_SECURE_COOKIE=1 for HTTPS. Set the coordinator's RARELINK_URL_ASTER, RARELINK_URL_RIVER and RARELINK_URL_CEDAR to the respective HTTPS origins, without a trailing slash. Configure matching RARELINK_KEY_ASTER, RARELINK_KEY_RIVER and RARELINK_KEY_CEDAR on the coordinator and the corresponding hospital. Each key should be randomly generated and at least 32 characters. RARELINK_PORT and RARELINK_HOST are optional per-process overrides, and RARELINK_DATA_DIR overrides the storage root.

The included accounts are fixed classroom accounts. The project uses synthetic features and labels and provides no real-world disease diagnosis. It has no account provisioning or production deployment controls. Use fictional records only.

## Files

- server.js — launcher, account sessions, hospital services and coordinator
- model.js — synthetic dataset, local training, FedAvg and evaluation
- portal.html — login screens, doctor workspace and federation dashboard
- START-RareLink.cmd — Windows launcher



