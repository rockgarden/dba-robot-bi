// 拆解结果：子问题编号小节平铺（主流 chat 流式排版，不套卡片）。
// 以 groups 为骨架逐节渲染，relatedResults 按 subQuestionId 对位；
// 缺结果的子问题显示状态而非整节丢失。执行中显示进度提示。
import type { MsgDataType, SubQuestionGroupType } from '../types';
import { Spinner } from './spinner';
import { MsgMarkDownLazy } from './msg-markdown-lazy';

const GROUP_STATUS_LABEL: Record<SubQuestionGroupType['status'], string> = {
  PENDING: '待执行',
  SUCCEEDED: '已完成',
  FAILED: '失败',
};

export function DecompositionResults({
  groups,
  data,
  loading,
  executionError,
}: {
  groups: SubQuestionGroupType[];
  data: Partial<MsgDataType> | undefined;
  loading: boolean;
  executionError: string;
}) {
  const related = data?.relatedResults ?? [];
  const relatedById = new Map(related.map((result) => [result.subQuestionId, result]));
  // 历史回放可能无 groups：退化为 relatedResults 顺序成节
  const sections =
    groups.length > 0
      ? groups.map((group) => ({
          key: group.subQuestionId,
          title: group.rewrittenQuestion,
          status: group.status as SubQuestionGroupType['status'] | undefined,
          errorMsg: group.errorMsg as string | undefined,
          result: relatedById.get(group.subQuestionId),
        }))
      : related.map((result, index) => ({
          key: result.subQuestionId ?? index,
          title: result.subQuestionText ?? '',
          status: undefined as SubQuestionGroupType['status'] | undefined,
          errorMsg: undefined as string | undefined,
          result,
        }));
  return (
    <div className="cu-decomp" data-testid="chat-decomposition">
      {loading && (
        <div className="cu-execute" role="status">
          <Spinner /> <span>拆解执行中…</span>
        </div>
      )}
      {executionError && (
        <div className="cu-execute-tip" role="alert">
          {executionError}
        </div>
      )}
      {sections.map((section, index) => (
        <section className="cu-decomp-result" key={section.key}>
          {section.title && (
            <div className="cu-decomp-result-title">
              <span className="cu-decomp-num">{index + 1}</span>
              {section.title}
            </div>
          )}
          {section.result?.textSummary ? (
            <div className="cu-execute-summary">
              <MsgMarkDownLazy textResult={section.result.textSummary} />
            </div>
          ) : section.result?.textResult ? (
            <div className="cu-execute-summary">
              <MsgMarkDownLazy textResult={section.result.textResult} />
            </div>
          ) : (
            !loading && (
              <div className="cu-decomp-pending">
                {section.errorMsg ||
                  (section.status ? GROUP_STATUS_LABEL[section.status] : '暂无结果')}
              </div>
            )
          )}
        </section>
      ))}
      {data?.decompositionWarning && (
        <div className="cu-execute-warning" role="status">
          {data.decompositionWarning}
        </div>
      )}
    </div>
  );
}
