// 欢迎态气泡：chat-sdk Chat/components/AgentTip 等价移植。
// 示例问题 chips 点击即发送（onSendMsg）；examples 为空回落 description。
export function AgentTip({
  agentName,
  description,
  examples,
  onSendMsg,
}: {
  agentName: string;
  description: string;
  examples: string[];
  onSendMsg: (value: string) => void;
}) {
  const questions = examples.map((q) => q.trim()).filter((q) => q !== '');
  return (
    <div className="cu-bubble-row cu-bubble-row-left">
      <span className="cu-avatar cu-avatar-bot" aria-hidden="true">
        助
      </span>
      <div className="cu-bubble cu-bubble-left">
        <div className="cu-tip-hello">您好，智能助理【{agentName}】将与您对话，试着问：</div>
        <div className="cu-tip-examples" data-testid="chat-agent-examples">
          {(questions.length > 0 ? questions : [description]).map(
            (question) =>
              question && (
                <button
                  type="button"
                  key={question}
                  className="cu-chip"
                  onClick={() => onSendMsg(question)}
                >
                  {question}
                </button>
              ),
          )}
        </div>
      </div>
    </div>
  );
}
