package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.response.MetricResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.service.MetricService;
import com.tencent.supersonic.headless.server.service.ModelService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;

import java.util.Arrays;
import java.util.Collections;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** backend-fix-plan B3-3 S2：Metric 写路径对象授权接线回归（指标挂所属 model 管理面）。 */
class MetricControllerTest {

    private final MetricService metricService = mock(MetricService.class);
    private final ModelService modelService = mock(ModelService.class);
    private final SemanticObjectPermissionChecker checker =
            mock(SemanticObjectPermissionChecker.class);
    private final MetricController controller =
            new MetricController(metricService, modelService, checker);

    private ModelResp model(String createdBy, String... admins) {
        ModelResp model = new ModelResp();
        model.setCreatedBy(createdBy);
        model.setAdmins(Arrays.asList(admins));
        model.setAdminOrgs(Collections.emptyList());
        return model;
    }

    @Test
    void updateChecksMetricCreatorPlusModelFace() {
        when(modelService.getModel(5L)).thenReturn(model("carol", "bob"));
        MetricResp metric = new MetricResp();
        metric.setModelId(5L);
        metric.setCreatedBy("dan");

        controller.requireMetricAdmin(User.get(2L, "alice"), metric);

        // 指标创建人 dan 自有权利 ∨ model 管理面（bob ∪ carol）
        verify(checker).requireAdmin(any(User.class), eq("dan"), eq(Arrays.asList("bob", "carol")),
                eq(Collections.emptyList()), eq("Metric"));
    }

    @Test
    void createChecksModelFaceOnly() {
        when(modelService.getModel(5L)).thenReturn(model("carol", "bob"));

        controller.requireModelAdminFace(User.get(2L, "alice"), 5L, null, "Metric");

        verify(checker).requireAdmin(any(User.class), eq("carol"), eq(Arrays.asList("bob", "carol")),
                eq(Collections.emptyList()), eq("Metric"));
    }

    @Test
    void missingMetricSkipsCheck() {
        controller.requireMetricAdmin(User.get(2L, "alice"), null);
        verify(checker, never()).requireAdmin(any(), any(), any(), any(), any());
    }

    @Test
    void missingModelDegradesToCreatorOrSuperAdmin() {
        when(modelService.getModel(8L)).thenReturn(null);
        MetricResp metric = new MetricResp();
        metric.setModelId(8L);
        metric.setCreatedBy("dan");

        controller.requireMetricAdmin(User.get(2L, "alice"), metric);

        verify(checker).requireAdmin(any(User.class), eq("dan"), eq(Collections.emptyList()),
                eq(Collections.emptyList()), eq("Metric"));
    }

    @Test
    void createWithMissingModelStillChecked() {
        when(modelService.getModel(8L)).thenReturn(null);

        controller.requireModelAdminFace(User.get(2L, "alice"), 8L, null, "Metric");

        // model 悬空：createdBy=null + 空管理面 → 仅 superAdmin 放行
        verify(checker).requireAdmin(any(User.class), isNull(), eq(Collections.emptyList()),
                eq(Collections.emptyList()), ArgumentMatchers.eq("Metric"));
    }
}
