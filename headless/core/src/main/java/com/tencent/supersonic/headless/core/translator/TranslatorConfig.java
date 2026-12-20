package com.tencent.supersonic.headless.core.translator;

import com.google.common.collect.Lists;
import com.tencent.supersonic.common.config.ParameterConfig;
import com.tencent.supersonic.common.pojo.Parameter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.List;

@Service("HeadlessTranslatorConfig")
@Slf4j
public class TranslatorConfig extends ParameterConfig {

    public static final Parameter TRANSLATOR_RESULT_LIMIT =
            new Parameter("s2.query-optimizer.resultLimit", "1000", "查询最大返回数据行数",
                    "为了前端展示性能考虑，请不要设置过大", "number", "语义翻译配置");

    public static final Parameter MULTI_FACT_SPLIT_ENABLE = new Parameter(
            "s2.translator.multi-fact.split.enable", "true", "是否开启多事实表分治聚合",
            "当查询同时引用多张存在扇出关系的事实表指标时，先按单事实表分别聚合再按公共维度缝合，避免多对多笛卡尔积膨胀",
            "bool", "语义翻译配置");

    public static final Parameter PARENT_GRAIN_FANOUT_GUARD_ENABLE = new Parameter(
            "s2.translator.parent-grain-fanout-guard.enable", "true", "是否开启父粒度 1:N 扇出半连接守卫",
            "当单指标模型查询仅在 WHERE 中关联 1:N 下游子表过滤时，自动按父表主键去重半连接后再聚合，避免父粒度度量被子表行数倍增膨胀",
            "bool", "语义翻译配置");

    public static final Parameter UNSAFE_CROSS_FACT_GROUPBY_BLOCK_ENABLE = new Parameter(
            "s2.translator.unsafe-cross-fact-groupby-block.enable", "true",
            "是否阻断跨对等事实表非安全维度分组扇出",
            "当单指标事实表查询在SELECT或GROUP BY中引用无直接N:1路径的对等事实表独有维度导致必然多对多膨胀时，编译期直接阻断并报错，避免静默输出错误汇总数",
            "bool", "语义翻译配置");

    @Override
    public List<Parameter> getSysParameters() {
        return Lists.newArrayList(TRANSLATOR_RESULT_LIMIT, MULTI_FACT_SPLIT_ENABLE,
                PARENT_GRAIN_FANOUT_GUARD_ENABLE, UNSAFE_CROSS_FACT_GROUPBY_BLOCK_ENABLE);
    }

}
