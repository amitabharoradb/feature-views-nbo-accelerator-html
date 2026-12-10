# TOC Plan — NBO HTML Explainer

Format: one self-contained HTML file, `html/nbo-explainer.html` (no external requests), with 3 sections: Overview, Part 1, Part 2. Animated SVG/CSS scenes, Kokoro `af_heart` narration pre-rendered and embedded as base64 (one audio track). Player controls: play/pause, prev/next, captions; side nav groups scenes under the 3 sections, each expandable/collapsible with an arrow; header pills jump to a section. Click-to-start (browsers block autoplay).

Sources: one file per section in `html/src/` (`01-overview.src.html`, `02-part1-batch.src.html`, `03-part2-realtime.src.html`); `html/tools/build_explainers.py` combines them.

---

## Section 1 · Overview — Architecture & business purpose (~4 min, concepts only)
1. **Hook** — customer intent changes in minutes; static offers miss it
2. **Business purpose** — next-best-offer for a digital bank (cards, savings, loans, mortgages, investments); synthetic data, no PII
3. **Three signals** — durable profile/transactions · request-time context · live Kafka behavior
4. **Architecture flow (animated)** — Delta → Feature Views (UC) → point-in-time training → Lakebase online store → Model Serving → Databricks App
5. **Databricks components map** — Unity Catalog, Feature Engineering/Feature Views, Lakeflow Jobs, Lakebase, MLflow + UC models, Model Serving (route-optimized), Feature Serving, Databricks App, AI/BI dashboard, Asset Bundles
6. **Two parts preview** — Part 1 batch foundation → Part 2 real-time; `nbo_end_to_end` job chains them
7. **Recap** + jumps to Part 1 / Part 2 sections

## Section 2 · Part 1 — Feature Views fundamentals (~10 min, code)
1. **Scope + job DAG** — `part1_job.yml`: setup → generate_data → define_feature_views → materialize → train_ranker → deploy_ranking_endpoint → latency_benchmark
2. **00_setup** — catalog/schema check; Lakebase online store `nbo` via `create_online_store(capacity="CU_1")`
3. **01_generate_data** — deterministic `xxhash64` synthetic data; tables: customers 100k, offers 40, transactions 5M, session_events 20M+, labels 400k; logistic acceptance model
4. **02_define_feature_views** — `create_feature` + `DeltaTableSource`; animated windows:
   - SlidingWindow: `cust_avg_balance_30d`, `cust_txn_count_7d`
   - TumblingWindow: `cust_spend_90d`
   - ColumnSelection: tier, risk band, income, tenure
5. **03_materialize_features** — aggregates offline+online on `CronSchedule`; ColumnSelection online-only via `TableTrigger`; wait-for-rows gate
6. **04_train_ranker** — point-in-time `create_training_set` (leakage animation), LightGBM, `fe.log_model` → UC `nbo_ranker@prod` (offline baseline)
7. **05_deploy_ranking_endpoint** — `RequestSource` (9 request cols) + passthrough features; `ProbaLGBM`; quality gates (AUC ≥ 0.70 …); `nbo_ranker_online@prod`; route-optimized endpoint `nbo-ranker-online`; request sends only `customer_id` + offer fields → automatic Lakebase lookup
8. **Latency benchmark** — 100 requests × 40 offers; results table
9. **Recap**

## Section 3 · Part 2 — Real-time recommendations (~10 min, code)
1. **Scope + job DAG** — `part2_job.yml`: kafka_topic → streaming_feature_views → replay_history → producer → realtime_serving → (feature_serving ∥ benchmark); why order matters (stream reads latest offset)
2. **The event** — topic `nbo-session-events`, key `customer_id`; JSON: `event_id, customer_id, event_time, event_type, product_category, dwell_ms, device`; sources: notebook 08 modes (topic/bounded/replay/continuous) + App clicks
3. **Auth** — UC connection `msk_kafka` + service credential; MSK IAM OAUTHBEARER (AWS-specific; note Azure/GCP alternatives)
4. **07_streaming_feature_views** — `fe.create_stream` (`KafkaStreamConfig`, `StreamConnectionConfig`) → ingest table `session_events_ingest` (dedup on `event_id`); RollingWindow 10m (`cust_clicks_10m`, `cust_cat_views_10m`, `cust_mobile_cat_views_10m` w/ device filter); SawtoothWindow 30d `cust_cat_views_30d` (Beta)
5. **Materialization & freshness** — `StreamingMode()` → Lakebase `nbostream_*` tables; animated event journey Kafka → ingestion → online table; freshness = `commit_time − event_time`
6. **09_realtime_serving** — replayed history for PIT training; `nbo_ranker_realtime` adds `cust_mobile_cat_views_10m`; endpoint `nbo-ranker-realtime`; rank-all request
7. **10_feature_serving_endpoint** — CustomUDF `spend_to_income` (UC Python fn); FeatureSpec `nbo_customer_profile`; endpoint `nbo-customer-features`
8. **Closing the loop** — App click → Kafka (kafkajs) → features update → rerank; freshness benchmark (200 markers)
9. **Recap** — "two-stage" = stage 1 stream → online store, stage 2 serving

---

## Decisions (approved 2026-12-09)
- TOC approved as-is
- "two-stage" = stage 1 stream → online store, stage 2 serving
- Kokoro generator committed: `html/tools/build_explainers.py` (sources in `html/src/`)
- 3 separate HTMLs merged into one explainer with 3 sections (2026-12-09)
- App + dashboard sections included
- Local install of kokoro + espeak-ng approved
