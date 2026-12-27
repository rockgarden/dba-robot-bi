// 问答配置依赖就绪检查测试(切片 p3-2 §0.b-4 三套提示的纯逻辑部分)。
import { describe, expect, it } from 'vitest';
import {
  buildPlannerPreset,
  getSmallTalkDependencyStatus,
  isCorrectorMissingModel,
  isMemoryReviewMissingModel,
} from './qa-dependency';
import type { ChatAppDraft } from './version-logic';

function app(patch: Partial<ChatAppDraft>): ChatAppDraft {
  return {
    prompt: '',
    enable: true,
    chatModelId: null,
    intercept: null,
    resultCorrectionEnabled: null,
    temperature: null,
    selfConsistencyNumber: null,
    ...patch,
  };
}

const READY = {
  QUERY_PLANNER: app({ enable: true, intercept: true }),
  SMALL_TALK: app({ chatModelId: 1 }),
};

describe('getSmallTalkDependencyStatus(三查矩阵)', () => {
  it('就绪:闲聊开启+模型+规划器+拦截 → 无告警', () => {
    const status = getSmallTalkDependencyStatus(READY);
    expect(status).toMatchObject({
      smallTalkEnabled: true,
      missingModel: false,
      missingPlanner: false,
      missingIntercept: false,
      hasDependencyIssue: false,
      warningText: '',
    });
  });

  it('缺应用模型 → missingModel,文案含「选择应用模型」', () => {
    const status = getSmallTalkDependencyStatus({
      ...READY,
      SMALL_TALK: app({ chatModelId: null }),
    });
    expect(status.missingModel).toBe(true);
    expect(status.warningText).toContain('选择应用模型');
  });

  it('缺规划器 → missingPlanner;规划器关但旧意图开 → 视为就绪(回退语义)', () => {
    const missing = getSmallTalkDependencyStatus({
      QUERY_PLANNER: app({ enable: false, intercept: true }),
      SMALL_TALK: app({ chatModelId: 1 }),
    });
    expect(missing.missingPlanner).toBe(true);

    const legacy = getSmallTalkDependencyStatus({
      QUERY_PLANNER: app({ enable: false }),
      INTENT_ANALYSIS: app({ enable: true, intercept: true }),
      SMALL_TALK: app({ chatModelId: 1 }),
    });
    expect(legacy.hasDependencyIssue).toBe(false);
  });

  it('规划器开但拦截关 → missingIntercept(含旧场景 intercept 回退)', () => {
    const status = getSmallTalkDependencyStatus({
      QUERY_PLANNER: app({ enable: true, intercept: false }),
      INTENT_ANALYSIS: app({ enable: true, intercept: true }),
      SMALL_TALK: app({ chatModelId: 1 }),
    });
    expect(status.missingIntercept).toBe(true);
    expect(status.warningText).toContain('拦截非数据查询与超范围问题');
  });

  it('闲聊未开启 → 三查全不触发', () => {
    const status = getSmallTalkDependencyStatus({
      QUERY_PLANNER: app({ enable: false }),
      SMALL_TALK: app({ enable: false }),
    });
    expect(status.hasDependencyIssue).toBe(false);
  });

  it('requiresPlanner=false(未绑定数据集):忽略规划器/拦截检查,仍查模型', () => {
    const status = getSmallTalkDependencyStatus(
      { SMALL_TALK: app({ chatModelId: null }) },
      false,
    );
    expect(status.missingModel).toBe(true);
    expect(status.missingPlanner).toBe(false);
    expect(status.missingIntercept).toBe(false);
  });
});

describe('修正/记忆评估缺模型警告', () => {
  it('isCorrectorMissingModel:仅修正场景开启且缺模型时告警', () => {
    expect(isCorrectorMissingModel('S2SQL_CORRECTOR', { S2SQL_CORRECTOR: app({}) })).toBe(true);
    expect(isCorrectorMissingModel('PHYSICAL_SQL_CORRECTOR', { PHYSICAL_SQL_CORRECTOR: app({}) })).toBe(true);
    expect(isCorrectorMissingModel('S2SQL_CORRECTOR', { S2SQL_CORRECTOR: app({ chatModelId: 2 }) })).toBe(false);
    expect(isCorrectorMissingModel('S2SQL_CORRECTOR', { S2SQL_CORRECTOR: app({ enable: false }) })).toBe(false);
    expect(isCorrectorMissingModel('S2SQL_PARSER', { S2SQL_PARSER: app({}) })).toBe(false);
  });

  it('isMemoryReviewMissingModel:仅 MEMORY_REVIEW 场景', () => {
    expect(isMemoryReviewMissingModel('MEMORY_REVIEW', { MEMORY_REVIEW: app({}) })).toBe(true);
    expect(isMemoryReviewMissingModel('S2SQL_CORRECTOR', { S2SQL_CORRECTOR: app({}) })).toBe(false);
  });
});

describe('buildPlannerPreset(一键开启)', () => {
  it('开启规划器主开关+拦截;闲聊缺模型时补 fallback 模型', () => {
    const next = buildPlannerPreset(
      { QUERY_PLANNER: app({ enable: false, intercept: false }), SMALL_TALK: app({ chatModelId: null }) },
      3,
    );
    expect(next.QUERY_PLANNER).toMatchObject({ enable: true, intercept: true });
    expect(next.SMALL_TALK).toMatchObject({ chatModelId: 3 });
  });

  it('闲聊已有模型不覆盖;fallback 为 null 不写模型', () => {
    const kept = buildPlannerPreset(
      { QUERY_PLANNER: app({ enable: false }), SMALL_TALK: app({ chatModelId: 5 }) },
      3,
    );
    expect(kept.SMALL_TALK).toMatchObject({ chatModelId: 5 });

    const none = buildPlannerPreset(
      { QUERY_PLANNER: app({ enable: false }), SMALL_TALK: app({ chatModelId: null }) },
      null,
    );
    expect(none.SMALL_TALK?.chatModelId).toBeNull();
  });
});
