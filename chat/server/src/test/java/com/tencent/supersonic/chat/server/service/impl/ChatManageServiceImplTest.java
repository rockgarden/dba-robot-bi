package com.tencent.supersonic.chat.server.service.impl;

import com.tencent.supersonic.chat.api.pojo.request.ChatExecuteReq;
import com.tencent.supersonic.chat.api.pojo.response.QueryResp;
import com.tencent.supersonic.chat.api.pojo.response.QueryResult;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatQueryDO;
import com.tencent.supersonic.chat.server.persistence.repository.ChatQueryRepository;
import com.tencent.supersonic.chat.server.persistence.repository.ChatRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ChatManageServiceImplTest {

    private static final String PLACEHOLDER_CHAT_NAME = "新问答对话";

    private final ChatRepository chatRepository = mock(ChatRepository.class);
    private final ChatQueryRepository chatQueryRepository = mock(ChatQueryRepository.class);
    private final ChatManageServiceImpl chatManageService = new ChatManageServiceImpl();

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(chatManageService, "chatRepository", chatRepository);
        ReflectionTestUtils.setField(chatManageService, "chatQueryRepository", chatQueryRepository);
    }

    @Test
    void saveQueryResultAutoTitlesPlaceholderChat() {
        when(chatQueryRepository.getChatQueryDO(1L)).thenReturn(new ChatQueryDO());
        chatManageService.saveQueryResult(buildExecuteReq(5, "统计近7天的销量"), new QueryResult());
        verify(chatRepository).updateChatNameIfPlaceholder(5L, "统计近7天的销量", PLACEHOLDER_CHAT_NAME);
    }

    @Test
    void saveQueryResultSkipsBlankQuestionTitle() {
        when(chatQueryRepository.getChatQueryDO(1L)).thenReturn(new ChatQueryDO());
        chatManageService.saveQueryResult(buildExecuteReq(5, "  \n "), new QueryResult());
        verify(chatRepository, never()).updateChatNameIfPlaceholder(any(), anyString(), anyString());
    }

    @Test
    void getAllBackfillsPlaceholderChatWithFirstQuestion() {
        ChatDO placeholderChat = buildChat(11L, PLACEHOLDER_CHAT_NAME);
        ChatDO namedChat = buildChat(12L, "销量专题");
        when(chatRepository.getAll("admin", 1)).thenReturn(Arrays.asList(placeholderChat, namedChat));
        when(chatQueryRepository.getChatQueries(11)).thenReturn(Arrays.asList(
                buildQueryResp(22L, "按地区分组"), buildQueryResp(21L, "统计近7天的销量")));
        chatManageService.getAll("admin", 1);
        verify(chatRepository).updateChatNameIfPlaceholder(11L, "统计近7天的销量", PLACEHOLDER_CHAT_NAME);
        verify(chatQueryRepository, never()).getChatQueries(12);
    }

    @Test
    void getAllSkipsPlaceholderChatWithoutQuestions() {
        ChatDO placeholderChat = buildChat(13L, null);
        when(chatRepository.getAll("admin", 1)).thenReturn(Collections.singletonList(placeholderChat));
        when(chatQueryRepository.getChatQueries(13)).thenReturn(Collections.emptyList());
        chatManageService.getAll("admin", 1);
        verify(chatRepository, never()).updateChatNameIfPlaceholder(any(), anyString(), anyString());
    }

    @Test
    void buildChatTitleFlattensWhitespace() {
        String title = ReflectionTestUtils.invokeMethod(chatManageService, "buildChatTitle",
                "统计\n近7天的\t销量");
        assertEquals("统计 近7天的 销量", title);
    }

    @Test
    void buildChatTitleTruncatesLongQuestion() {
        StringBuilder longQuestion = new StringBuilder();
        for (int i = 0; i < 40; i++) {
            longQuestion.append("问");
        }
        String truncated = ReflectionTestUtils.invokeMethod(chatManageService, "buildChatTitle",
                longQuestion.toString());
        assertEquals(31, truncated.length());
        assertTrue(truncated.endsWith("…"));
    }

    private ChatExecuteReq buildExecuteReq(Integer chatId, String queryText) {
        ChatExecuteReq chatExecuteReq = new ChatExecuteReq();
        chatExecuteReq.setQueryId(1L);
        chatExecuteReq.setChatId(chatId);
        chatExecuteReq.setQueryText(queryText);
        return chatExecuteReq;
    }

    private ChatDO buildChat(Long chatId, String chatName) {
        ChatDO chatDO = new ChatDO();
        chatDO.setChatId(chatId);
        chatDO.setChatName(chatName);
        return chatDO;
    }

    private QueryResp buildQueryResp(Long questionId, String queryText) {
        QueryResp queryResp = new QueryResp();
        queryResp.setQuestionId(questionId);
        queryResp.setQueryText(queryText);
        return queryResp;
    }
}
