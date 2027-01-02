// 执行结果区（P6-2 对齐 legacy ExecuteItem）：
// 加载态/错误提示/无权限说明/WARNING/MISMATCH(可展开原始结果)/耗时 tip/图表↔表格切换 +
// 分发：PLAIN_TEXT→Markdown、WEB_SERVICE→textResult、WEB_PAGE→iframe、其余→ChatMsg 渲染器分发。
import { useMemo, useState } from 'react';
import { MsgContentTypeEnum } from '../constants';
import { hasDataResponse } from '../chat-logic';
import type { MsgDataType } from '../types';
import { Spinner } from './spinner';
import { ChatMsg } from './chat-msg';
import { MsgTable } from './msg-table';
import { MsgMarkDownLazy } from './msg-markdown-lazy';
import { MsgWebPage } from './msg-web-page';

export function ExecuteItem({
  executeLoading,
  executeTip,
  executeErrorMsg,
  data,
  interpretStreaming,
  question = '',
  chartIndex = 0,
  triggerResize,
  isSimpleMode,
  onMsgContentTypeChange,
  onDataUpdate,
}: {
  executeLoading: boolean;
  executeTip: string;
  executeErrorMsg: string;
  data: Partial<MsgDataType> | undefined;
  interpretStreaming: boolean;
  question?: string;
  chartIndex?: number;
  triggerResize?: boolean;
  isSimpleMode?: boolean;
  onMsgContentTypeChange?: (type: string) => void;
  onDataUpdate?: (data: MsgDataType) => void;
}) {
  const [contentType, setContentType] = useState<MsgContentTypeEnum>();
  const [showTable, setShowTable] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const chatMsgData = useMemo(
    () =>
      data
        ? ({ ...data, queryColumns: data.queryColumns, queryResults: data.queryResults } as MsgDataType)
        : undefined,
    [data],
  );

  if (executeLoading) {
    return (
      <div className="cu-execute" role="status">
        <Spinner /> <span>查询中…</span>
      </div>
    );
  }
  const hasData = hasDataResponse(data);
  if (!executeTip && !hasData && !data?.textSummary && !data?.textResult) {
    return null;
  }
  const { queryMode, queryAuthorization, interpretStatus, interpretWarning } = data || {};
  const isChartType =
    contentType === MsgContentTypeEnum.METRIC_TREND ||
    contentType === MsgContentTypeEnum.METRIC_BAR ||
    contentType === MsgContentTypeEnum.METRIC_PIE;
  const renderContent = () => {
    if (queryMode === 'PLAIN_TEXT') {
      return <MsgMarkDownLazy textResult={data?.textResult || ''} />;
    }
    if (queryMode === 'WEB_SERVICE') {
      return <div className="cu-web-service">{data?.textResult}</div>;
    }
    if (queryMode === 'WEB_PAGE') {
      return <MsgWebPage response={data?.response || ''} />;
    }
    // textResult-only(文本态/简单模式)也进 ChatMsg:列与行可为空数组,由决策链走 TEXT/MARKDOWN
    if ((!hasData && !data?.textResult) || !data?.queryColumns || !data?.queryResults) {
      return null;
    }
    return (
      <ChatMsg
        queryId={data?.queryId}
        question={question || data?.question || ''}
        data={chatMsgData as MsgDataType}
        onDataUpdate={onDataUpdate}
        chartIndex={chartIndex}
        triggerResize={triggerResize}
        forceShowTable={showTable}
        isSimpleMode={isSimpleMode}
        onMsgContentTypeChange={(type) => {
          setContentType(type);
          onMsgContentTypeChange?.(type);
        }}
      />
    );
  };
  const summaryBlock = data?.textSummary ? (
    <div className="cu-execute-summary" data-testid="chat-execute-summary">
      <MsgMarkDownLazy textResult={data.textSummary} />
    </div>
  ) : null;
  return (
    <div className="cu-execute" data-testid="chat-execute-item">
      {executeTip && (
        <div className="cu-execute-tip" role="status">
          {executeTip}
        </div>
      )}
      {executeErrorMsg && <div className="cu-execute-error">{executeErrorMsg}</div>}
      {queryAuthorization?.message && (
        <div className="cu-execute-auth-tip" data-testid="chat-auth-tip">
          {queryAuthorization.message}
        </div>
      )}
      {interpretStatus === 'WARNING' && (
        <div className="cu-execute-warning" role="status" data-testid="chat-execute-warning">
          {interpretWarning || '解析结果存在歧义，请确认'}
        </div>
      )}
      {interpretStatus === 'MISMATCH' && (
        <div className="cu-execute-warning cu-execute-mismatch" role="status" data-testid="chat-execute-mismatch">
          <span>{interpretWarning || '解析结果与问题存在部分匹配'}</span>
          <button type="button" className="cu-tool-btn" onClick={() => setShowRaw((v) => !v)}>
            {showRaw ? '收起原始结果' : '展开原始结果'}
          </button>
          {showRaw && <MsgTable data={data as MsgDataType} />}
        </div>
      )}
      {interpretStreaming && (
        <div className="cu-execute-streaming">
          <Spinner /> <span>解读生成中…</span>
        </div>
      )}
      {isChartType ? (
        <div className="cu-viz">
          {/* mockup 回答卡语义:结论文本收进卡内,位于图表区上方;头部仅保留图表/表格切换 */}
          {summaryBlock}
          <div className="cu-viz-head">
            <div className="cu-viz-seg">
              <button
                type="button"
                data-testid="chat-chart-switch"
                className={!showTable ? 'cu-viz-seg-on' : ''}
                onClick={() => setShowTable(false)}
              >
                图表
              </button>
              <button
                type="button"
                data-testid="chat-table-switch"
                className={showTable ? 'cu-viz-seg-on' : ''}
                onClick={() => setShowTable(true)}
              >
                表格
              </button>
            </div>
          </div>
          {renderContent()}
        </div>
      ) : (
        <>
          {summaryBlock}
          {renderContent()}
        </>
      )}
    </div>
  );
}
