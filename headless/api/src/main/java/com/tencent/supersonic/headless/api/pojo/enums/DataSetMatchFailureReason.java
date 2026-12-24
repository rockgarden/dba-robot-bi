package com.tencent.supersonic.headless.api.pojo.enums;

/**
 * Why Agent dataset routing did not produce a trustworthy candidate list.
 *
 * <p>This is deliberately separate from "no matching dataset": a malformed model response or a
 * transient model failure is a technical routing failure, not evidence that the requested data is
 * unavailable.
 */
public enum DataSetMatchFailureReason {
    NONE,
    MODEL_CALL_FAILED,
    EMPTY_RESPONSE,
    INVALID_JSON,
    OUTPUT_SCHEMA_INVALID,
    UNRESOLVED_CANDIDATES,
    AUTHORIZATION_FILTERED
}
