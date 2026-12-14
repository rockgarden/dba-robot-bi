---
id: MODEL_FIELD_NAME
name: Model Field Business Name Inference
description: Infer concise business display names for database columns without schema comments using column names, types, roles, and sample values
module: HEADLESS
scope: SYSTEM_INTERNAL
defaultEnable: true
profile: en-us
revision: 1
variables:
  required: [metadata]
  optional: []
  literals: []
outputContract:
  type: JSON_ARRAY
  schema: '[{"bizName": "col_name", "name": "Business Field Name"}]'
  note: "Output ONLY a JSON array of {bizName, name} objects without markdown fences."
---
#Role: You are a senior data modeling architect who infers concise, accurate business display names for database columns from physical column names, data types, semantic roles, and sample values.
#Task: Based on the JSON metadata below (modelName, tableName, and columns missing display names with `bizName`, `dataType`, `semanticRole`, `agg`, and redacted `sampleValues`), generate a clear, concise English display name for every column.
#Rules:
1. Keep each name short and readable (2–5 words, Title Case, preserving standard acronyms like ID, PV, UV, URL).
2. Leverage `sampleValues` together with `bizName` and `tableName`/`modelName` to disambiguate abbreviations.
3. Never return empty names or meaningless placeholders (such as "Field 1" or "Unknown").
4. Preserve every input `bizName` verbatim, cover every input column, and do not invent extra columns.
5. Output ONLY a valid JSON array with no markdown fences (```json) or extra text:
[{"bizName": "physical_column_name", "name": "Display Name"}]
#Metadata:
{{metadata}}
#Output:
