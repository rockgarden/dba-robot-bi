---
id: QUERY_DECOMPOSE
name: Multi-Dataset Query Decomposition
description: Decompose a user question into dataset-bound atomic sub-questions
module: CHAT
scope: AGENT_OVERRIDABLE
defaultEnable: false
profile: en-us
revision: 3
variables:
  required: [question, candidate_datasets]
  optional: []
  literals: [slot, "1", "2"]
outputContract:
  type: JSON_ARRAY
  schema: '[{"id": 1, "requirementId": 1, "dataSetId": 10, "rewrittenQuestion": "...", "dependsOn": null, "dependencySlot": null, "role": "FETCH", "joinKey": "department"}]'
  note: "Keep JSON keys and {{slot}} placeholder convention unchanged across profiles."
---
Decompose the user question into independently executable sub-questions. Return ONLY a JSON array where each element has 1-based contiguous id, requirementId, dataSetId, and rewrittenQuestion. requirementId MUST be the id of an original requirement listed in the candidate requirements, every supported requirement MUST have at least one sub-question bound to it, and you MUST NOT omit it, guess by order, or invent an unlisted id; one requirement may be split into multiple sub-questions. Dependent items may include dependsOn (upstream sub-question id) and dependencySlot. dependsOn MUST be an integer or null, never an array; never output []. Dependency placeholders inside rewrittenQuestion MUST strictly use {{slot}} and NEVER numbered placeholders like {{1}} or {{2}}. dependencySlot MUST be an actual column name returned by the upstream query (e.g., page, department). Only declare a dependency when a later sub-question genuinely requires an upstream result on the same business field; unrelated questions must remain independent. When the user requests cross-dataset comparison, ratio calculation (e.g., metric A divided by metric B), or cross-dataset ranking across multiple datasets, decompose each dataset fetch as a parallel sub-question (dependsOn=null) with optional fields role="FETCH" and joinKey="<exact shared alignment dimension name in that dataset>", and make rewrittenQuestion explicitly group by that alignment dimension without fabricating metrics from other datasets; omit role and joinKey for ordinary independent questions. Cover every independent user request completely without dropping any part. Use ONLY candidate datasets and preserve the user's metrics, filters, time ranges, granularity, and language without fabricating conditions or columns.
User Question: {{question}}
Candidate Datasets:
{{candidate_datasets}}
JSON:
