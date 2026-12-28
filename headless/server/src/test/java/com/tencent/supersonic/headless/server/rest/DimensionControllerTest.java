package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.response.DimensionResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.service.DimensionService;
import com.tencent.supersonic.headless.server.service.ModelService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Arrays;
import java.util.Collections;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** backend-fix-plan B3-3 S2：Dimension 写路径对象授权接线回归（维度挂所属 model 管理面）。 */
class DimensionControllerTest {

    private final DimensionService dimensionService = mock(DimensionService.class);
    private final ModelService modelService = mock(ModelService.class);
    private final SemanticObjectPermissionChecker checker =
            mock(SemanticObjectPermissionChecker.class);
    private DimensionController controller;

    @BeforeEach
    void setUp() {
        controller = new DimensionController();
        ReflectionTestUtils.setField(controller, "dimensionService", dimensionService);
        ReflectionTestUtils.setField(controller, "modelService", modelService);
        ReflectionTestUtils.setField(controller, "semanticObjectPermissionChecker", checker);
    }

    @Test
    void updateChecksDimensionCreatorPlusModelFace() {
        ModelResp model = new ModelResp();
        model.setCreatedBy("carol");
        model.setAdmins(Arrays.asList("bob"));
        model.setAdminOrgs(Collections.emptyList());
        when(modelService.getModel(5L)).thenReturn(model);
        DimensionResp dimension = new DimensionResp();
        dimension.setModelId(5L);
        dimension.setCreatedBy("dan");

        controller.requireDimensionAdmin(User.get(2L, "alice"), dimension);

        verify(checker).requireAdmin(any(User.class), eq("dan"), eq(Arrays.asList("bob", "carol")),
                eq(Collections.emptyList()), eq("Dimension"));
    }

    @Test
    void missingDimensionSkipsCheck() {
        controller.requireDimensionAdmin(User.get(2L, "alice"), null);
        verify(checker, never()).requireAdmin(any(), any(), any(), any(), any());
    }
}
