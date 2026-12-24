package com.tencent.supersonic.chat.api.pojo.response;

/**
 * Top-level outcome of a chat query, independent of the transport-level {@link
 * com.tencent.supersonic.headless.api.pojo.response.QueryState}.
 *
 * <p>SUCCESS means every required demand produced an answer. PARTIAL_SUCCESS means some
 * demands were answered but at least one was not queried or failed. NEED_CLARIFICATION
 * and FAILED mean no complete answer was produced.
 */
public enum QueryOverallStatus {
    SUCCESS,
    PARTIAL_SUCCESS,
    NEED_CLARIFICATION,
    FAILED
}
