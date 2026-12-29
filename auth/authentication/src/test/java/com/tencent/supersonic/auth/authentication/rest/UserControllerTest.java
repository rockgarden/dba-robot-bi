package com.tencent.supersonic.auth.authentication.rest;

import com.tencent.supersonic.auth.api.authentication.pojo.UserToken;
import com.tencent.supersonic.auth.api.authentication.request.UserReq;
import com.tencent.supersonic.auth.api.authentication.request.UserTokenReq;
import com.tencent.supersonic.auth.api.authentication.request.UserUpdateReq;
import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class UserControllerTest {

    private UserService userService;
    private UserController userController;
    private HttpServletRequest request;
    private HttpServletResponse response;

    @BeforeEach
    void setUp() {
        userService = mock(UserService.class);
        userController = new UserController(userService);
        request = mock(HttpServletRequest.class);
        response = mock(HttpServletResponse.class);
    }

    private User admin(Long id, String name) {
        return new User(id, name, name, name + "@test.com", 1, null);
    }

    private User normalUser(Long id, String name) {
        return new User(id, name, name, name + "@test.com", 0, null);
    }

    @Test
    void adminCanDeleteOtherUser() throws IllegalAccessException {
        User currentUser = admin(1L, "admin");
        User targetUser = normalUser(2L, "alice");
        when(userService.getCurrentUser(request, response)).thenReturn(currentUser);
        when(userService.getUserList(null)).thenReturn(List.of(currentUser, targetUser));

        userController.delete(2L, request, response);

        verify(userService).deleteUser(2L);
    }

    @Test
    void adminCannotDeleteHimselfById() {
        User currentUser = admin(1L, "admin");
        when(userService.getCurrentUser(request, response)).thenReturn(currentUser);
        when(userService.getUserList(null)).thenReturn(List.of(currentUser));

        IllegalAccessException ex = assertThrows(IllegalAccessException.class,
                () -> userController.delete(1L, request, response));

        assertTrue(ex.getMessage().contains("不能删除当前登录用户"));
        verify(userService, never()).deleteUser(1L);
    }

    @Test
    void adminCannotDeleteHimselfByNameWhenIdDiffers() {
        // 当前用户 id 未落库时（如默认用户），仅靠用户名匹配也需拦截
        User currentUser = admin(null, "admin");
        User targetUser = admin(1L, "admin");
        when(userService.getCurrentUser(request, response)).thenReturn(currentUser);
        when(userService.getUserList(null)).thenReturn(List.of(currentUser, targetUser));

        IllegalAccessException ex = assertThrows(IllegalAccessException.class,
                () -> userController.delete(1L, request, response));

        assertTrue(ex.getMessage().contains("不能删除当前登录用户"));
        verify(userService, never()).deleteUser(1L);
    }

    @Test
    void nonAdminCannotDeleteAnyUser() {
        User currentUser = normalUser(1L, "alice");
        User targetUser = normalUser(2L, "bob");
        when(userService.getCurrentUser(request, response)).thenReturn(currentUser);
        when(userService.getUserList(null)).thenReturn(List.of(currentUser, targetUser));

        IllegalAccessException ex = assertThrows(IllegalAccessException.class,
                () -> userController.delete(2L, request, response));

        assertTrue(ex.getMessage().contains("only admin can delete user"));
        verify(userService, never()).deleteUser(2L);
    }

    @Test
    void deleteNonExistentUserThrows() {
        User currentUser = admin(1L, "admin");
        when(userService.getCurrentUser(request, response)).thenReturn(currentUser);
        when(userService.getUserList(null)).thenReturn(List.of(currentUser));

        RuntimeException ex = assertThrows(RuntimeException.class,
                () -> userController.delete(99L, request, response));

        assertTrue(ex.getMessage().contains("user not exist"));
        verify(userService, never()).deleteUser(99L);
    }

    @Test
    void adminCanUpdateUser() throws IllegalAccessException {
        User currentUser = admin(1L, "admin");
        when(userService.getCurrentUser(request, response)).thenReturn(currentUser);

        UserUpdateReq userUpdateReq = new UserUpdateReq();
        userUpdateReq.setId(2L);
        userUpdateReq.setIsAdmin(1);

        userController.updateUser(userUpdateReq, request, response);

        verify(userService).updateUser(userUpdateReq);
    }

    @Test
    void nonAdminCannotUpdateUser() {
        User currentUser = normalUser(1L, "alice");
        when(userService.getCurrentUser(request, response)).thenReturn(currentUser);

        UserUpdateReq userUpdateReq = new UserUpdateReq();
        userUpdateReq.setId(2L);
        userUpdateReq.setIsAdmin(1);

        IllegalAccessException ex = assertThrows(IllegalAccessException.class,
                () -> userController.updateUser(userUpdateReq, request, response));

        assertTrue(ex.getMessage().contains("only admin can update user"));
        verify(userService, never()).updateUser(userUpdateReq);
    }

    @Test
    void registerForcesIsAdminToZero() {
        UserReq userReq = new UserReq();
        userReq.setName("attacker");
        userReq.setPassword("123456");
        userReq.setIsAdmin(1);

        userController.register(userReq);

        assertEquals(0, userReq.getIsAdmin());
        verify(userService).register(userReq);
    }

    @Test
    void getUserTokensMasksPlaintextAndGenerateReturnsPlaintextOnce() {
        User alice = normalUser(1L, "alice");
        when(userService.getCurrentUser(request, response)).thenReturn(alice);
        UserToken rawToken = new UserToken();
        rawToken.setId(10);
        rawToken.setName("ci-token");
        rawToken.setUserName("alice");
        rawToken.setToken("eyJhbGciOiJIUzI1NiJ9.supersecretpayload.signature12345");
        when(userService.getUserTokens("alice")).thenReturn(List.of(rawToken));
        when(userService.generateToken("ci-token", "alice", 86400000L)).thenReturn(rawToken);

        UserTokenReq createReq = new UserTokenReq();
        createReq.setName("ci-token");
        createReq.setExpireTime(86400000L);
        UserToken created = userController.generateToken(createReq, request, response);
        assertEquals("eyJhbGciOiJIUzI1NiJ9.supersecretpayload.signature12345", created.getToken());

        List<UserToken> listed = userController.getUserTokens(request, response);
        assertEquals(1, listed.size());
        assertEquals("eyJhb********12345", listed.get(0).getToken());
    }

    @Test
    void generateTokenRejectsNonPositiveExpireTime() {
        User alice = normalUser(1L, "alice");
        when(userService.getCurrentUser(request, response)).thenReturn(alice);
        UserTokenReq expiredReq = new UserTokenReq();
        expiredReq.setName("expired");
        expiredReq.setExpireTime(-100L);
        assertThrows(InvalidArgumentException.class,
                () -> userController.generateToken(expiredReq, request, response));
    }

    @Test
    void getUserTokenAndDeleteUserTokenEnforceOwnership() {
        User alice = normalUser(1L, "alice");
        User bob = normalUser(2L, "bob");
        UserToken bobToken = new UserToken();
        bobToken.setId(20);
        bobToken.setName("bob-key");
        bobToken.setUserName("bob");
        bobToken.setToken("abcdefghij1234567890");
        when(userService.getUserToken(20L)).thenReturn(bobToken);

        // alice 越权读取/删除 bob 的令牌 → 403 InvalidPermissionException
        when(userService.getCurrentUser(request, response)).thenReturn(alice);
        assertThrows(InvalidPermissionException.class,
                () -> userController.getUserToken(20L, request, response));
        assertThrows(InvalidPermissionException.class,
                () -> userController.deleteUserToken(20L, request, response));
        verify(userService, never()).deleteUserToken(20L);

        // bob 本人读取(脱敏)/删除 → 放行
        when(userService.getCurrentUser(request, response)).thenReturn(bob);
        UserToken fetched = userController.getUserToken(20L, request, response);
        assertEquals("abcde********67890", fetched.getToken());
        userController.deleteUserToken(20L, request, response);
        verify(userService).deleteUserToken(20L);
    }
}
