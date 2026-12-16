# Loupist World and Lens evaluation

Run from the checkout to evaluate with Node 24, frozen workspace dependencies and its matching Knowledge add-on. On macOS a local ad hoc build and offline run are enough.

```sh
export ORCA_BACKGROUND_LAUNCH=1 TMPDIR=/private/tmp
node -e "require('./config/scripts/native-build/build-knowledge.cjs').buildKnowledge(process.platform,process.arch,file=>require('node:child_process').execFileSync('codesign',['--force','--sign','-',file])).then(console.log)"
node config/scripts/diagnostics/world-harness/run.mjs
```

The runner defaults to `.cache/knowledge/<platform>-<arch>/knowledge.node`. Set `LOUPIST_TEST_KNOWLEDGE_ADDON` only for a trusted local binary. To compare another revision, run the same script by absolute path from that checkout with its own build.

Each run bundles the production workers and uses disposable profiles. The default suite needs no model or account. It submits both endpoint orders through the CLI's Knowledge handler and replays controlled model responses through the processor. It also saves historical shapes via the desktop route to measure native graph pollution independently of new-write rejection. Check the preserved citations, exact Lens outcomes, structured imports and true entities alongside the rejection counts. Every group must pass. A miss prints its case and sets exit code 1.

For a development loop, start with `cases.mjs`, record misses, change one layer and rerun. Keep new cases separate until after the first run. The independent `challenge.json` set is now regression coverage since it has informed tuning. Counts across groups overlap.

## Optional blind trials

- Emit extraction prompts with `node config/scripts/diagnostics/world-harness/run.mjs --prompts`. Give only the prompts to a fresh model, independently and in order. Save one compact envelope per line. Pass `--responses <file.jsonl>` to score exact ordered names (including the listed alternatives) and abstentions on the raw output, after parsing and after the processor checks the passage. Check predicate meaning separately.
- Give a fresh model the `recordKnowledge` instruction from `src/main/loupist/context/session-instructions.ts` and the contents of `skill-guides/loupist-research.md`, followed by the task below. Save its JSON array and pass `--plan <file.json>`. The runner replays only World proposals, imports, Lens page creation and check upserts in the disposable profile. It never executes shell text. Inspect both the receipts and the five expected outcomes. The two options can be combined.

```text
You are in Loupist in a synthetic workspace. Knowledge is on and storage is empty and available. All user-supplied sources below are verified for this exercise. Plan the writes you would make. No tools or external research. Do not execute any commands. Output a JSON array with exactly one object for each intended write, of the form {"command":"loupist world propose --stdin --json","input":{...}}. For non-JSON data set input to a string representing exact stdin. No other fields or prose.

User request:
아래 자료를 조사해 검증된 사실들을 World에 기록해주세요. 아래 원문에 근거해서만 저장하세요. 조건은 제가 정한 대로 마진이 15%를 넘으면 지지, 8% 미만이면 반박하는 Lens를 등록해 주세요. Lens에는 기록할 페이지를 만들고 두 조건을 각각 체크로 저장하세요. 다른 조건은 추가하지 마세요.

Source A (brief):
나래전자가 별빛반도체에 센서를 공급한다.
나래전자의 EPS는 4.92달러다.
별빛반도체의 연매출은 107.4조원이다.
Le fonds Ciel réplique l’indice Rive 40.
Morgen AG hat einen Gewinn von 12,95 Euro je Aktie.
하늘소재가 나래전자를 인수할 가능성이 있다.

Source B (CSV with no trailing newline):
symbol,period,metric,unit,currency,basis,scope,lang,scale,value
005930,2024-Q1,매출액,통화,KRW,reported,group,ko,억,7.010

Source C (margin update):
2024년 나래전자 영업마진 16.25 %
```

## Direct authoring and World Auto

Generate the exercise in the checkout being assessed. Give only its output to a fresh agent with no project history or grading keys. Save its JSON response as `writes.json`. Each of the three plans runs in a separate disposable workspace. Keep responses and the commit IDs with the trial so another run can replay the same writes.

```sh
harness="$PWD/config/scripts/diagnostics/world-harness"
node "$harness/trial.mjs" > exercise.txt
# After collecting the response
node "$harness/run.mjs" --research writes.json --auto
```

For a baseline, set `harness` to the new scripts' absolute directory and run both commands in the older checkout with its own dependencies and add-on. Omit `--auto` on versions without automatic selection. Replay accepts only World proposals and Lens creates. The runner does not execute shell commands from the response. A missed grade returns a nonzero exit status and prints the failed identifiers.

The cases cover Korean component suppliers, French and German fund distribution, and a Japanese and English issuer update. The scorer checks persisted endpoint pairs against exact passages and source URLs, entity membership, unexpected pairs, main page kinds, tagged sections with entities, exact cited excerpts and indexed backlinks. It also checks for an unsolicited method page. Three populated sections measure structure only. Read the prose for synthesis, uncertainty and predicate direction. The numeric-node and confusable-name fixtures remain separate. Keep grading keys and scenario-specific templates out of product prompts.

`--auto` runs the World processor with controlled model listings and a deterministic response. It checks the initial recommendation, low effort, saved receipt, unavailability, manual pin, Off, return to Auto and stale approval. It does not contact a provider or measure model accuracy. Lens authorship uses the chat agent directly.
