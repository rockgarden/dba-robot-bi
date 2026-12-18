import { isMobile } from '../../utils/utils';
import {
  DislikeOutlined,
  LikeOutlined,
  DownloadOutlined,
  RedoOutlined,
  FileJpgOutlined,
} from '@ant-design/icons';
import { Button, Dropdown, Menu } from 'antd';
import { CLS_PREFIX } from '../../common/constants';
import { useContext, useState } from 'react';
import classNames from 'classnames';
import { updateQAFeedback } from '../../service';
import { useMethodRegister } from '../../hooks';
import { ChartItemContext } from '../ChatItem';

type Props = {
  queryId: number;
  scoreValue?: number;
  isLastMessage?: boolean;
  isParserError?: boolean;
  isSimpleMode?: boolean;
  onExportData?: (format: 'csv' | 'xlsx') => void | Promise<void>;
  onReExecute?: (queryId: number) => void;
};

const Tools: React.FC<Props> = ({
  queryId,
  scoreValue,
  isLastMessage,
  isParserError = false,
  isSimpleMode = false,
  onExportData,
  onReExecute,
}) => {
  const [score, setScore] = useState(scoreValue || 0);
  const [exportLoading, setExportLoading] = useState<boolean>(false);
  const prefixCls = `${CLS_PREFIX}-tools`;

  const exportItems = [
    { label: '导出 CSV（当前结果）', key: 'csv' },
    { label: '导出 Excel（全量数据）', key: 'xlsx' },
  ];

  const handleExport = async (format: 'csv' | 'xlsx') => {
    setExportLoading(true);
    try {
      await onExportData?.(format);
    } finally {
      setExportLoading(false);
    }
  };

  const like = () => {
    setScore(5);
    updateQAFeedback(queryId, 5);
  };

  const dislike = () => {
    setScore(1);
    updateQAFeedback(queryId, 1);
  };

  const likeClass = classNames(`${prefixCls}-like`, {
    [`${prefixCls}-feedback-active`]: score === 5,
  });
  const dislikeClass = classNames(`${prefixCls}-dislike`, {
    [`${prefixCls}-feedback-active`]: score === 1,
  });

  const { call } = useContext(ChartItemContext);

  return (
    <div className={prefixCls}>
      {!isMobile && (
        <div className={`${prefixCls}-feedback`}>
          {/* <div>这个回答正确吗？</div> */}

          <div className={`${prefixCls}-feedback-left`}>
            {!isParserError && (
              <>
                <Dropdown
                  overlay={
                    <Menu
                      items={exportItems}
                      onClick={({ key }) => {
                        // 只响应已知的导出格式，避免新增菜单项时被误当作导出格式
                        if (key === 'csv' || key === 'xlsx') {
                          handleExport(key);
                        }
                      }}
                    />
                  }
                  trigger={['click']}
                  disabled={exportLoading}
                >
                  <Button size="small" type="text" loading={exportLoading}>
                    <DownloadOutlined />
                    <span className={`${prefixCls}-font-style`}>导出数据</span>
                  </Button>
                </Dropdown>
                {!isSimpleMode && (
                  <Button
                    size="small"
                    onClick={() => {
                      call('downloadChartAsImage');
                    }}
                    type="text"
                  >
                    <FileJpgOutlined />
                    <span className={`${prefixCls}-font-style`}>导出图片</span>
                  </Button>
                )}
                {isLastMessage && (
                  <Button
                    size="small"
                    onClick={() => {
                      onReExecute?.(queryId);
                    }}
                    type="text"
                  >
                    <RedoOutlined />
                    <span className={`${prefixCls}-font-style`}>再试一次</span>
                  </Button>
                )}
              </>
            )}
          </div>
          <div className={`${prefixCls}-feedback-left`}>
            <LikeOutlined className={likeClass} onClick={like} style={{ marginRight: 10 }} />
            <DislikeOutlined
              className={dislikeClass}
              onClick={e => {
                e.stopPropagation();
                dislike();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default Tools;
