// 拆解结果（P6-1 骨架）：子问题分组状态列表 + relatedResults 文本摘要。
// 完整渲染（每子问题图表/明细）随 P6-2 ChatMsg 全家替换。
import type { MsgDataType, SubQuestionGroupType } from '../types';
import { Spinner } from './spinner';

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
  return (
    <div className="cu-decomp" data-testid="chat-decomposition">
      {groups.length > 0 && (
        <ol className="cu-decomp-groups">
          {groups.map((group) => (
            <li key={group.subQuestionId} className={`cu-decomp-group cu-decomp-${group.status.toLowerCase()}`}>
              <span className="cu-decomp-status">{GROUP_STATUS_LABEL[group.status]}</span>
              <span className="cu-decomp-question">{group.rewrittenQuestion}</span>
              {group.errorMsg && <span className="cu-decomp-error">{group.errorMsg}</span>}
            </li>
          ))}
        </ol>
      )}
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
      {related.map((result, index) => (
        <div className="cu-decomp-result" key={result.subQuestionId ?? index}>
          {result.subQuestionText && (
            <div className="cu-decomp-result-title">{result.subQuestionText}</div>
          )}
          {result.textSummary && <div className="cu-execute-summary">{result.textSummary}</div>}
        </div>
      ))}
      {data?.decompositionWarning && (
        <div className="cu-execute-warning" role="status">
          {data.decompositionWarning}
        </div>
      )}
    </div>
  );
}
