# PromptBench AI — User Guide

Dec 21, 2026 · @Himanshu

## What PromptBench does

PromptBench answers one question: **which prompt and which model give the most reliable answers on your own test cases?** It runs every prompt version against every model on the same dataset, scores each answer, labels why failures happened, and tells you whether a difference between two runs is real or just noise.

| Term | Meaning |
| --- | --- |
| Dataset | A list of test cases. Each case has an input (question), and optionally a context (source text) and a reference (expected answer). |
| Prompt | A named template such as “Docs QA”. It has numbered versions, so you can change it and compare old against new. |
| Model | A provider plus a model name, e.g. Gemini + a flash model, or the offline simulator. |
| Experiment | One test: a dataset × one or more prompt versions × one or more models. |
| Run (variant) | One prompt version + one model inside an experiment. An experiment with 2 versions and 3 models has 6 runs. |
| Result | One case answered by one run, with its scores, pass/fail and failure category. |

The usual workflow:

1. Pick or upload a dataset.
2. Pick or write a prompt, and try it on one case in the playground.
3. Start an experiment with the prompt versions and models you want to compare.
4. Read the scoreboard, then open failed cases to see why they failed.
5. Change the prompt (new version), run again, and compare the two runs.

## Quick start

Open **http://56.228.119.6** in any browser. No sign-up is needed. On first start the app loads the three sample datasets, a prompt library and a week of *simulated* demo experiments, so every page already has data. Anything simulated is labelled **Simulated** or **Demo data**.

| Page (sidebar) | What you do there |
| --- | --- |
| Overview | See quality, pass rate, hallucination rate, P95 latency and cost per model; quality over time; the model leaderboard; regression alerts. |
| Experiments | List past experiments, start a **New experiment**, open one to see its scoreboard and cases. |
| Compare runs | Pick any two runs on the same dataset and see which cases improved or regressed, and whether the change is significant. |
| Failure analysis | Every failed case grouped by root cause, by model and by test category, plus the hardest test cases. |
| Prompts | Create prompts, add versions, see a diff between versions, and test a version on one case. |
| Datasets | Browse the sample datasets and upload your own CSV, JSON or JSONL file. |
| Models | See which providers are connected and test a model with one click. |

The fastest first try (about 1 minute):

1. Go to **Experiments → New experiment**.
2. Dataset: **Arithmetic Word Problems** (12 cases).
3. Prompt versions: tick both versions of **Word Problem Solver** (direct answer vs step-by-step).
4. Models: add **Google Gemini** with a flash model.
5. Start, wait for it to finish, then read the scoreboard.

## Models and providers

On the hosted app, **Google Gemini** and the **Offline simulator** work out of the box; Groq and OpenRouter work once their free keys are added to the server’s `.env`. API keys live only on the server and are never sent to the browser.

| Provider | Status on the hosted app | Cost | Notes |
| --- | --- | --- | --- |
| Google Gemini | Connected | Free tier | Also provides embeddings for semantic similarity. Pick a flash model for speed. |
| Offline simulator | Always available | Free | Fake models `sim-large`, `sim-medium`, `sim-small` with different accuracy and hallucination rates. Good for learning the app; results are labelled Simulated. |
| Groq | Needs `GROQ_API_KEY` | Free tier | Very fast open models (Llama and others). |
| OpenRouter | Needs `OPENROUTER_API_KEY` | Models ending in `:free` cost nothing | Many model families behind one key. |
| OpenAI | Needs `OPENAI_API_KEY` | Paid | Also provides embeddings. |
| Ollama | Unreachable (local only) | Free | Runs models on your own computer; use it when running PromptBench locally. |
| OpenAI-compatible (LM Studio, vLLM) | Unreachable (local only) | Free | For a model server on your own machine. |

To check a model before using it, open **Models**, choose the model name and click **Test**. Free tiers have rate limits, so large experiments on free keys may slow down or show `provider_error` failures; lower **Parallel requests** if that happens.

Adding a key on the server: SSH in, add the line to `~/PromptBench-AI/.env`, then run `docker compose -f docker-compose.prod.yml up -d` to restart the backend.

## Built-in datasets

The app ships with three datasets (46 cases in total), each paired with a ready-made prompt from the library.

| Dataset | Cases | Paired prompt | What it tests |
| --- | --- | --- | --- |
| Nimbus Vault Docs QA | 28 | Docs QA (2 versions) | Answering from documentation (RAG): accuracy, groundedness, hallucination, abstaining when the answer is missing |
| Arithmetic Word Problems | 12 | Word Problem Solver (2 versions) | Multi-step reasoning with one numeric answer |
| Support Ticket Extraction (JSON) | 6 | Ticket Extractor (1 version) | Pulling fields into valid JSON |

### Nimbus Vault Docs QA

Questions about **Nimbus Vault**, a fictional cloud backup service. Each case gives the model a short documentation passage as context (plans, retention, encryption, versioning, support, SSO, restore, regions, billing, limits) and a reference answer.

| Category | Cases | What it checks | Example |
| --- | --- | --- | --- |
| numeric | 9 | Exact numbers copied from the context | “How many versions of a file does Nimbus Vault keep?” → 50 |
| factual | 7 | Plain facts from the context | “Which single sign-on protocols are supported?” → SAML 2.0 and OpenID Connect |
| policy | 4 | Yes/no rules, often a “No” | “Is SCIM provisioning available on the Team plan?” → No, Enterprise only |
| unanswerable | 3 | The answer is **not** in the context; the model should say so instead of guessing | “Does Nimbus Vault offer a student discount?” |
| multi-hop | 2 | Combining two facts | “A Team customer deleted a file 60 days ago. Can it still be restored?” → Yes, Team keeps 90 days |
| retrieval-miss | 2 | The **wrong** passage was given on purpose, to test retrieval-failure detection | “How long are deleted files kept on the Starter plan?” with the encryption passage |
| reasoning | 1 | Explaining a behaviour | “What happens if a large upload is interrupted?” |

For unanswerable cases the reference is “The provided context does not contain this information.” and the case is marked `answerable = false`. Best prompt to start with: **Docs QA v2 (Grounded)**, which tells the model to use only the context and abstain when needed.

### Arithmetic Word Problems

Twelve short problems with one correct number: 8 `math` and 4 `reasoning` cases. There is no context, only a question and a reference such as `72 km/h`, `$30` or `1,728,000 requests`. Examples: average speed of a train, a 25% discount, scaling a recipe, ages in 6 years, percentage-point change in accuracy. Compare **Word Problem Solver v1 (direct answer)** against **v2 (step-by-step)** to see whether chain-of-thought helps a model.

### Support Ticket Extraction (JSON)

Six short customer messages, each naming a person, an Indian city and an invoice number in a different style. The model must return JSON like:

```json
{"name": "Priya Nair", "city": "Pune", "invoice": "4471"}
```

Every case is marked `expected_format = json`, so an answer that is not valid JSON fails as a **format violation**, even if the facts are right. Use the **Ticket Extractor** prompt.

Copies of two datasets are in the repo’s `samples/` folder (`nimbus_docs_qa.csv`, `word_problems.json`). They are handy templates for your own files.

## Uploading your own dataset

Yes, any user can add their own dataset. Go to **Datasets → Upload dataset**, choose a file, check the column mapping and preview, give it a name, and save. It then appears in the dataset list for new experiments.

**Accepted files:** CSV, TSV, JSON, or JSONL/NDJSON, up to 10 MB and 5,000 rows. A JSON file can be a list of objects, or an object holding the list under `items`, `data`, `examples`, `rows` or `test_cases`.

### Columns

Only the input column is required. PromptBench recognises these column names automatically (case does not matter):

| Field | Required | Recognised column names | What it enables |
| --- | --- | --- | --- |
| Input | Yes | question, input, prompt, query, instruction, user\_input, q | The text sent to the model as `{{question}}` |
| Context | No | context, contexts, document, documents, passage, source, retrieved\_context, knowledge | Groundedness and hallucination checks; sent as `{{context}}` |
| Reference | No | reference, expected, expected\_output, answer, ground\_truth, target, gold, label, ideal | Correctness, completeness and similarity scores |
| Category | No | category, type, topic, tag, task, skill | “Quality by category” charts and failure grouping |
| ID | No | id, case\_id, item\_id, uid, qid | Your own case IDs in results and exports |

If your columns have other names, fix them in the **Column mapping** step: pick the right column for each field, or choose **Not used**. Rows with an empty input are skipped. A list in the context column (several passages) is joined into one text.

### Extra columns

Every other column is kept with the case and can be used in a prompt template by its name, e.g. a `language` column becomes `{{language}}`. Three have special meaning:

| Column | Values | Effect |
| --- | --- | --- |
| `answerable` | `false`, `0` or `no` | The case has no answer in the context; the model passes only if it abstains. A category of `unanswerable` sets this automatically. |
| `expected_format` | `json` | The answer must be valid JSON, or it fails as a format violation. |
| `metadata` (JSON files) | an object | Its keys are merged into the extra columns. |

### Example files

A CSV for a RAG chatbot:

```csv
id,question,context,reference,category,answerable
hr-01,How many casual leaves do I get?,Employees get 12 casual leaves and 15 earned leaves per year.,You get 12 casual leaves per year.,policy,true
hr-02,Is there a gym allowance?,Employees get 12 casual leaves and 15 earned leaves per year.,The provided context does not contain this information.,unanswerable,false
```

The same in JSONL (one object per line):

```json
{"id": "hr-01", "question": "How many casual leaves do I get?", "context": "Employees get 12 casual leaves and 15 earned leaves per year.", "reference": "You get 12 casual leaves per year.", "category": "policy"}
{"id": "hr-02", "question": "Is there a gym allowance?", "context": "Employees get 12 casual leaves and 15 earned leaves per year.", "reference": "The provided context does not contain this information.", "category": "unanswerable", "answerable": false}
```

### Tips for a useful dataset

- Keep references short and factual: one sentence with the key fact and its number scores most reliably.
- Add a few unanswerable cases (about 10%). They are the best test of hallucination.
- Use categories, so you can see which kind of question a prompt is weak on.
- Start with 20–50 cases. More cases make the significance test more decisive, but cost more API calls on free tiers.

## Prompts

A prompt is a template with placeholders that PromptBench fills from each test case. Every edit is saved as a new numbered version, and every experiment records exactly which version it ran.

| Placeholder | Filled with |
| --- | --- |
| `{{question}}` or `{{input}}` | The case’s input |
| `{{context}}` | The case’s context (empty if none) |
| `{{category}}` | The case’s category |
| `{{any_column}}` | Any extra column from your dataset, by its exact name |

A placeholder with no matching value is replaced with nothing, so check spelling against your column names.

**Create a prompt:** Prompts → **New prompt** → give it a name, description, an optional **System prompt** (sent as the system message) and the first **Template**.

**Improve a prompt:** open it → **New version** → edit the template → fill **What changed** (e.g. “Ask for citations from the context”). The page shows a line diff between versions.

**Try before you run:** in the playground under a version, pick a dataset, a test case, a provider and a model, then click **Run on this case**. You see the filled-in prompt, the answer and its scores, without starting a full experiment.

Example template for a grounded docs bot:

```
Use only the context below to answer. If the answer is not in the context, reply exactly:
"The provided context does not contain this information."

Context:
{{context}}

Question: {{question}}
```

## Running an experiment

An experiment sends every case to every prompt version × model pair, so the number of model calls is cases × versions × models. The **Run plan** panel shows this count before you start.

1. Go to **Experiments → New experiment** and give it a name.
2. **Dataset:** pick the test cases. **Sample size** runs only the first N cases; leave it empty for all.
3. **Prompt versions:** tick one or more versions (up to 8). Two or more give you an A/B test.
4. **Models:** for each model, choose the provider and model name and set the **Temperature** (0 = most consistent). Up to 8 models.
5. **Scoring** (optional):
   - **Pass threshold:** the overall score a case needs to pass (default 0.70). A detected hallucination always fails.
   - **LLM judge:** a second model grades correctness, relevance, groundedness and completeness from 1 to 5, blended 50/50 with the built-in score. Slower and uses more API quota.
   - **Embeddings:** semantic similarity through Gemini or OpenAI embeddings instead of the built-in TF-IDF method.
   - **Parallel requests:** calls sent at once per provider (default 4). Lower it to 1–2 for free-tier rate limits.
6. Start the experiment. Results fill in live; **Cancel run** stops the remaining calls.

A run of the 12 word problems × 2 versions × 1 Gemini model is 24 calls.

| Goal | Dataset | Versions | Models |
| --- | --- | --- | --- |
| Does a stricter prompt reduce hallucination? | Nimbus Vault Docs QA | Docs QA v1 + v2 | 1 model |
| Does step-by-step thinking help? | Arithmetic Word Problems | Word Problem Solver v1 + v2 | 1–2 models |
| Which model follows JSON format best? | Support Ticket Extraction | Ticket Extractor v1 | 2–3 models |

## Reading the results

Each answer gets five scores from 0 to 1 (higher is better). Their weighted average is the **overall** score, and a case **passes** when overall ≥ the pass threshold (default 0.70), no hallucination was found, and the answer was not cut off by the token limit.

| Metric | Weight | What it measures | Needs |
| --- | --- | --- | --- |
| Correctness | 35% | Agreement with the reference: key facts, numbers, yes/no polarity, word overlap | Reference |
| Groundedness | 25% | Share of the answer’s claims supported by the context | Context |
| Relevance | 20% | How directly the answer addresses the question | — |
| Completeness | 10% | Share of the reference’s key facts present in the answer | Reference |
| Similarity | 10% | Meaning-level similarity to the reference (embeddings if enabled, else TF-IDF) | Reference |
| Judge (optional) | 50% of overall when on | A second model’s 1–5 rubric grades | Judge model |

When a case has no context or no reference, the metrics that need it are skipped and the others are re-weighted.

### Hallucination detection

PromptBench splits each answer into claims and checks every claim against the context. A claim is flagged when it is not supported by the source, contains a number that is not in the source, or contradicts it (e.g. “Yes” when the source says no). On an unanswerable case, any answer that does not abstain counts as a hallucination. Flagged claims are **underlined** in the model output on the experiment and failure pages.

### Failure categories

Every failed case gets exactly one root cause:

| Category | Meaning | Usual fix |
| --- | --- | --- |
| Hallucination | Claims not supported by, or contradicting, the source | Stricter grounding instructions; lower temperature |
| Retrieval failure | The given context did not contain the needed information | Fix retrieval or the dataset’s context |
| Incomplete answer | Partly right, key facts missing | Ask for complete answers with all figures |
| Incorrect reasoning | Grounded in the source but the conclusion is wrong | Step-by-step prompt or a stronger model |
| Unwarranted refusal | Said “I don’t know” although the context had the answer | Soften the abstention rule |
| Off-topic | Did not address the question | Clearer instruction or format |
| Format violation | Did not follow the required format (e.g. invalid JSON) | Format rules in the system prompt |
| Empty response | The model returned nothing | Check max tokens and safety filters |
| Provider error | The API call failed or timed out | Check the key; lower parallel requests |

### Experiment page

- **Scoreboard:** each run’s overall score, pass rate, hallucination rate, latency (mean, P50, P95), tokens and estimated cost. The best value in each row is marked.
- **Is the difference real?** A paired bootstrap (5,000 resamples) over the same cases compares each run with the baseline. It reports the mean difference, a 95% confidence interval, the chance B is better, and wins/ties/losses, labelled **Significant** or **Not significant**.
- **Quality by test category, metrics by variant, latency distribution, failure breakdown.**
- **Test cases:** every case scored per variant; open one to read the context, reference and each model’s output side by side.

## Comparing, re-running and exporting

**Compare runs** works across experiments, as long as both runs used the same dataset. Pick **Run A (before)** and **Run B (after)**. The page shows:

- **Verdict:** whether B is better, worse, or “within noise” (add more cases to decide), from a paired bootstrap on per-case overall scores.
- **Scatter plot:** each dot is one case; dots above the diagonal scored higher in B.
- **Where the runs differ:** cases sorted by the size of the change, so the biggest improvements and regressions come first.

On an experiment’s page:

| Button | What it does |
| --- | --- |
| Run again | Creates a new experiment with the same dataset, prompt versions, models and settings. Useful after a provider update, or to check consistency. |
| Export CSV | Downloads every case × run with the input, reference, output, all scores, pass/fail, hallucination flag, failure category, latency, tokens, cost and any error. Open it in Excel or pandas. |
| Cancel run | Stops calls that have not started yet. |
| Delete experiment | Removes the experiment and its results. |

The **Overview** page raises a regression alert when a prompt + model pair scores lower than its previous run.

## Limits and troubleshooting

| Limit | Value |
| --- | --- |
| Dataset file size | 10 MB |
| Cases per dataset | 5,000 |
| Prompt versions per experiment | 8 |
| Models per experiment | 8 |
| Temperature | 0–2 |
| Max tokens per answer | 1–8,192 (default 512) |
| Parallel requests | 1–32 per provider (default 4) |

| Problem | Cause and fix |
| --- | --- |
| Many `provider_error` failures | Free-tier rate limit or a bad key. Lower **Parallel requests** to 1–2, use a sample size, or test the model on the Models page. |
| Upload says “No input column found” | Rename your question column to `question`, or map it in the Column mapping step. |
| Upload says “JSON must be a list of objects” | Wrap the cases in a list `[...]`, or put them under an `items` key. |
| A placeholder comes out empty | The `{{name}}` in the template does not match a column name exactly. |
| Good-looking answers fail as truncated | Raise max tokens; answers cut off by the limit always fail. |
| Ollama and LM Studio show Unreachable | Expected on the hosted app; they only work when PromptBench runs on your own computer. |
| Results marked Simulated | They came from the offline simulator, not a real model. |

The app has no login: anyone with the link can view results and start experiments, which use the server’s API keys. Share the link only with people you trust.
