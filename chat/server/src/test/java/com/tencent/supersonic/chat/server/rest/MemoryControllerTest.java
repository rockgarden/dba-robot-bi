package com.tencent.supersonic.chat.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.chat.api.pojo.enums.MemoryStatus;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryBatchStatusReq;
import com.tencent.supersonic.chat.api.pojo.response.MemoryStatusCountResp;
import com.tencent.supersonic.chat.server.pojo.ChatMemory;
import com.tencent.supersonic.chat.server.service.AgentVersionPermissionService;
import com.tencent.supersonic.chat.server.service.MemoryService;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MemoryControllerTest {

    private MemoryController controller;
    private MemoryService memoryService;
    private AgentVersionPermissionService permissionService;
    private HttpServletRequest request;
    private HttpServletResponse response;
    private User adminUser;

    @BeforeEach
    void setUp() {
        controller = new MemoryController();
        memoryService = mock(MemoryService.class);
        permissionService = mock(AgentVersionPermissionService.class);
        ReflectionTestUtils.setField(controller, "memoryService", memoryService);
        ReflectionTestUtils.setField(controller, "agentVersionPermissionService", permissionService);
        request = mock(HttpServletRequest.class);
        response = mock(HttpServletResponse.class);
        adminUser = new User(1L, "admin", "Admin", "admin@test.com", 1, null);
    }

    @Test
    void statusCountsReturnsAggregatedCountsForAuthenticatedUser() {
        MemoryStatusCountResp expected = MemoryStatusCountResp.builder()
                .total(6).pending(2).enabled(3).disabled(1).build();
        when(memoryService.getStatusCounts(10, adminUser)).thenReturn(expected);

        try (MockedStatic<UserHolder> holder =
                mockStatic(UserHolder.class, Mockito.CALLS_REAL_METHODS)) {
            holder.when(() -> UserHolder.findUser(request, response)).thenReturn(adminUser);
            MemoryStatusCountResp actual = controller.statusCounts(10, request, response);
            assertEquals(6, actual.getTotal());
            assertEquals(2, actual.getPending());
            assertEquals(3, actual.getEnabled());
            assertEquals(1, actual.getDisabled());
        }
    }

    @Test
    void batchUpdateStatusChecksAdminPerAgentAndDelegatesToService() {
        ChatMemory m1 = ChatMemory.builder().id(101L).agentId(10).build();
        ChatMemory m2 = ChatMemory.builder().id(102L).agentId(10).build();
        when(memoryService.getMemoryById(101L)).thenReturn(m1);
        when(memoryService.getMemoryById(102L)).thenReturn(m2);

        ChatMemoryBatchStatusReq req = ChatMemoryBatchStatusReq.builder()
                .agentId(10)
                .ids(Arrays.asList(101L, 102L))
                .status(MemoryStatus.ENABLED)
                .build();
        when(memoryService.batchUpdateStatus(req, adminUser)).thenReturn(2);

        try (MockedStatic<UserHolder> holder =
                mockStatic(UserHolder.class, Mockito.CALLS_REAL_METHODS)) {
            holder.when(() -> UserHolder.findUser(request, response)).thenReturn(adminUser);
            Integer updated = controller.batchUpdateStatus(req, request, response);
            assertEquals(2, updated);
            verify(permissionService).requireAdmin(10, adminUser);
            verify(memoryService).batchUpdateStatus(req, adminUser);
        }
    }

    @Test
    void batchUpdateStatusRejectsCrossAgentUnauthorizedAndInvalidInput() {
        User nonAdmin = new User(2L, "bob", "Bob", "bob@test.com", 0, null);
        ChatMemory foreign = ChatMemory.builder().id(201L).agentId(99).build();
        when(memoryService.getMemoryById(201L)).thenReturn(foreign);
        doThrow(new AccessException("forbidden"))
                .when(permissionService).requireAdmin(99, nonAdmin);

        try (MockedStatic<UserHolder> holder =
                mockStatic(UserHolder.class, Mockito.CALLS_REAL_METHODS)) {
            holder.when(() -> UserHolder.findUser(request, response)).thenReturn(nonAdmin);

            // 1. 跨助理无权限被拦截
            ChatMemoryBatchStatusReq unauthReq = ChatMemoryBatchStatusReq.builder()
                    .ids(Collections.singletonList(201L))
                    .status(MemoryStatus.DISABLED)
                    .build();
            assertThrows(AccessException.class,
                    () -> controller.batchUpdateStatus(unauthReq, request, response));
            verify(memoryService, never()).batchUpdateStatus(unauthReq, nonAdmin);

            // 2. 空 ids、仅含 null 元素、超 100 条均被 400 InvalidArgumentException 拦截
            ChatMemoryBatchStatusReq emptyReq = ChatMemoryBatchStatusReq.builder()
                    .agentId(10).ids(Collections.emptyList()).status(MemoryStatus.ENABLED).build();
            assertThrows(InvalidArgumentException.class,
                    () -> controller.batchUpdateStatus(emptyReq, request, response));

            ChatMemoryBatchStatusReq onlyNullReq = ChatMemoryBatchStatusReq.builder()
                    .agentId(10).ids(Collections.singletonList(null)).status(MemoryStatus.ENABLED)
                    .build();
            assertThrows(InvalidArgumentException.class,
                    () -> controller.batchUpdateStatus(onlyNullReq, request, response));

            List<Long> tooMany = LongStream.rangeClosed(1, 101).boxed().collect(Collectors.toList());
            ChatMemoryBatchStatusReq overLimitReq = ChatMemoryBatchStatusReq.builder()
                    .agentId(10).ids(tooMany).status(MemoryStatus.ENABLED).build();
            assertThrows(InvalidArgumentException.class,
                    () -> controller.batchUpdateStatus(overLimitReq, request, response));

            // 3. 传 agentId 与记录真实 agentId 不一致被拒绝
            ChatMemoryBatchStatusReq mismatchReq = ChatMemoryBatchStatusReq.builder()
                    .agentId(10).ids(Collections.singletonList(201L)).status(MemoryStatus.ENABLED)
                    .build();
            assertThrows(InvalidArgumentException.class,
                    () -> controller.batchUpdateStatus(mismatchReq, request, response));
        }
    }
}
