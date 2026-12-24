import { Card, Tag } from 'antd';
import React from 'react';
import { RequirementOutcomeType } from '../../common/type';

type Props = {
  outcomes?: RequirementOutcomeType[];
};

const RequirementOutcomeCard: React.FC<Props> = ({ outcomes }) => {
  if (!outcomes?.length) {
    return null;
  }
  return (
    <Card
      className="ss-chat-decomposition-outcomes"
      size="small"
      title="需求完成情况"
    >
      {outcomes.map((outcome, index) => {
        const outcomeLabel =
          outcome.state === 'ANSWERED' ? '已查询' : outcome.state === 'FAILED' ? '查询失败' : '未查询';
        const outcomeColor =
          outcome.state === 'ANSWERED' ? 'success' : outcome.state === 'FAILED' ? 'error' : 'warning';
        const description = outcome.source || outcome.description || `需求 ${outcome.requirementId || index + 1}`;
        return (
          <div
            className="ss-chat-decomposition-outcome"
            key={outcome.requirementId || index}
            data-outcome-state={outcome.state}
          >
            <div className="ss-chat-decomposition-heading">
              <Tag color={outcomeColor}>{outcomeLabel}</Tag>
              <span className="ss-chat-decomposition-question">{description}</span>
            </div>
            {outcome.state !== 'ANSWERED' && (
              <div className="ss-chat-decomposition-outcome-message">
                {outcome.message || '该需求未完成，请重试。'}
              </div>
            )}
            {(outcome.subQuestionId != null || outcome.dataSetId != null) && (
              <div className="ss-chat-decomposition-meta">
                {outcome.subQuestionId != null && <span>对应子问题 {outcome.subQuestionId}</span>}
                {outcome.subQuestionId != null && outcome.dataSetId != null && <span> · </span>}
                {outcome.dataSetId != null && <span>数据集 #{outcome.dataSetId}</span>}
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
};

export default RequirementOutcomeCard;
