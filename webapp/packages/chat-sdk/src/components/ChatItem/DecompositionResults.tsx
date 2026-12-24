import { Alert, Card, Spin, Tag, Typography } from 'antd';
import React from 'react';
import { MsgDataType, SubQuestionGroupType } from '../../common/type';
import ExecuteItem from './ExecuteItem';
import './DecompositionResults.less';

type Props = {
  groups?: SubQuestionGroupType[];
  data?: MsgDataType;
  loading?: boolean;
  executionError?: string;
  isSimpleMode?: boolean;
  triggerResize?: boolean;
};

const collectResults = (result?: MsgDataType, results: Map<number, MsgDataType> = new Map()) => {
  if (!result) {
    return results;
  }
  if (result.subQuestionId != null) {
    results.set(result.subQuestionId, result);
  }
  result.relatedResults?.forEach(related => collectResults(related, results));
  return results;
};

const groupsFromResults = (results: Map<number, MsgDataType>): SubQuestionGroupType[] =>
  Array.from(results.values())
    .map((result): SubQuestionGroupType => ({
      subQuestionId: result.subQuestionId!,
      rewrittenQuestion: result.subQuestionText || '',
      dataSetId: result.subQuestionDataSetId || 0,
      status: result.queryState === 'SUCCESS' ? 'SUCCEEDED' : 'FAILED',
      candidateParses: [],
    }))
    .sort((left, right) => left.subQuestionId - right.subQuestionId);

const DecompositionResults: React.FC<Props> = ({
  groups,
  data,
  loading = false,
  executionError,
  isSimpleMode = false,
  triggerResize,
}) => {
  const results = collectResults(data);
  const visibleGroups = groups?.length ? groups : groupsFromResults(results);
  const outcomes = data?.requirementOutcomes || [];
  if (visibleGroups.length === 0 && outcomes.length === 0) {
    return null;
  }

  const answeredCount = outcomes.filter(outcome => outcome.state === 'ANSWERED').length;
  const hasUnfinishedOutcome = outcomes.some(outcome => outcome.state !== 'ANSWERED');
  const isPartial =
    data?.decompositionStatus === 'PARTIAL' ||
    visibleGroups.some(group => group.status === 'FAILED') ||
    data?.overallStatus === 'PARTIAL_SUCCESS' ||
    hasUnfinishedOutcome;
  const isFailed = data?.overallStatus === 'FAILED' || (outcomes.length > 0 && answeredCount === 0);
  const noticeMessage = outcomes.length > 0
    ? isFailed
      ? `查询未完成：0/${outcomes.length} 项需求已返回结果`
      : isPartial
        ? `查询部分完成：已完成 ${answeredCount}/${outcomes.length} 项需求`
        : '多数据集查询结果'
    : isPartial
      ? '多数据集查询部分完成'
      : '多数据集查询结果';
  const noticeDescription = hasUnfinishedOutcome
    ? '未完成的需求、原因及对应子问题已在下方逐项标出。各数据集结果独立展示，不进行跨数据集汇总或对比，请勿将部分结果当作完整答案。'
    : '以下子问题分别查询各自的数据集；结果独立展示，不进行跨数据集汇总或对比。请核对是否覆盖完整问题。';
  return (
    <div className="ss-chat-decomposition">
      <Alert
        className="ss-chat-decomposition-notice"
        type={isFailed ? 'error' : isPartial ? 'warning' : 'info'}
        showIcon
        message={noticeMessage}
        description={noticeDescription}
      />
      {outcomes.length > 0 && (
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
      )}
      {executionError && (
        <Alert
          className="ss-chat-decomposition-error"
          type="error"
          showIcon
          message={executionError}
        />
      )}
      {visibleGroups.map((group, index) => {
        const result = results.get(group.subQuestionId);
        const isOutOfScope = !group.dataSetId && group.status === 'FAILED';
        const isExecuting = loading && !result && group.status !== 'FAILED';
        const isSucceeded = result?.queryState === 'SUCCESS';
        const isSkipped = result?.queryState === 'EMPTY';
        const status = isExecuting
          ? '查询中'
          : isSucceeded
          ? result?.decompositionStatus === 'PARTIAL'
            ? '依赖问题部分完成'
            : '已完成'
          : isOutOfScope
          ? '超出数据范围'
          : isSkipped
          ? '等待依赖结果'
          : group.status === 'PENDING'
          ? '等待依赖结果'
          : '未完成';
        const statusColor = isExecuting
          ? 'processing'
          : isSucceeded
          ? result?.decompositionStatus === 'PARTIAL'
            ? 'warning'
            : 'success'
          : isOutOfScope
          ? 'warning'
          : isSkipped
          ? 'default'
          : 'error';
        const dataSetName = group.candidateParses?.[0]?.dataSet?.name;
        const errorMessage =
          result?.errorMsg ||
          group.errorMsg ||
          (isSkipped ? '上游问题未完成，已跳过此问题。' : undefined) ||
          (!isExecuting && !isSucceeded ? '未返回查询结果。' : undefined);

        return (
          <Card
            key={group.subQuestionId}
            className="ss-chat-decomposition-group"
            size="small"
            title={
              <div className="ss-chat-decomposition-heading">
                <Typography.Text strong>子问题 {group.subQuestionId}</Typography.Text>
                <Tag color={statusColor}>{status}</Tag>
              </div>
            }
          >
            <div className="ss-chat-decomposition-question">{group.rewrittenQuestion}</div>
            <div className="ss-chat-decomposition-meta">
              数据集：{dataSetName || (group.dataSetId ? `#${group.dataSetId}` : '无匹配数据集')}
              {group.dependsOn != null && (
                <span> · 依赖子问题 {group.dependsOn}</span>
              )}
            </div>
            {isExecuting && <Spin size="small" />}
            {!isExecuting && !isSucceeded && errorMessage && (
              <Alert
                className="ss-chat-decomposition-error"
                type={isSkipped || isOutOfScope ? 'warning' : 'error'}
                showIcon
                message={errorMessage}
              />
            )}
            {isSucceeded && result && (
              <div className="ss-chat-decomposition-result">
                {result.decompositionStatus === 'PARTIAL' && (
                  <Alert
                    className="ss-chat-decomposition-error"
                    type="warning"
                    showIcon
                    message="此问题已查询成功，但其后续依赖问题未全部完成。"
                  />
                )}
                <ExecuteItem
                  queryId={result.queryId || data?.queryId}
                  question={group.rewrittenQuestion}
                  queryMode={result.queryMode}
                  executeLoading={false}
                  chartIndex={index}
                  data={result}
                  triggerResize={triggerResize}
                  isSimpleMode={isSimpleMode}
                />
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
};

export default DecompositionResults;
