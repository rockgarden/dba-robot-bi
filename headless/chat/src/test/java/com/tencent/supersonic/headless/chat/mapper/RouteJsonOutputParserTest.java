package com.tencent.supersonic.headless.chat.mapper;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class RouteJsonOutputParserTest {

    @Test
    void escapesQuotesInsideReasonWhilePreservingValidJsonStructure() {
        String malformed = "[{\"dataSetId\":1,\"score\":90,\"reason\":\"包含\"访问次数\"指标\"},"
                + "{\"dataSetId\":2,\"score\":88,\"reason\":\"包含\"利润\"指标\"}]";

        String repaired = RouteJsonOutputParser.escapeUnescapedQuotesInStrings(malformed);
        JSONArray parsed = JSON.parseArray(repaired);

        assertEquals(2, parsed.size());
        assertEquals("包含\"访问次数\"指标", parsed.getJSONObject(0).getString("reason"));
        assertEquals("包含\"利润\"指标", parsed.getJSONObject(1).getString("reason"));
        assertEquals(1L, parsed.getJSONObject(0).getLongValue("dataSetId"));
    }

    @Test
    void keepsAlreadyEscapedQuotesAndBackslashSequencesUntouched() {
        String valid = "[{\"reason\":\"已经转义的\\\"引号\\\"和路径C:\\\\tmp\",\"score\":0.5}]";

        String repaired = RouteJsonOutputParser.escapeUnescapedQuotesInStrings(valid);

        assertEquals(valid, repaired);
        assertEquals("已经转义的\"引号\"和路径C:\\tmp",
                JSON.parseArray(repaired).getJSONObject(0).getString("reason"));
    }

    @Test
    void leavesEmptyOrNullPayloadForCallerToClassify() {
        assertNull(RouteJsonOutputParser.escapeUnescapedQuotesInStrings(null));
        assertEquals("", RouteJsonOutputParser.escapeUnescapedQuotesInStrings(""));
    }
}
