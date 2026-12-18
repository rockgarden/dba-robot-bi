import { buildExportFileName, CSV_MAX_EXPORT_ROWS, downloadBlob, exportCsvFile } from './utils';

/**
 * 用可捕获内容的假 Blob 代替 jsdom Blob，
 * 直接断言生成的 CSV 文本（不受编码/解码影响）。
 */
class MockBlob {
  static lastInstance: MockBlob | null = null;
  parts: (string | ArrayBuffer | ArrayBufferView)[];
  type: string;

  constructor(parts: (string | ArrayBuffer | ArrayBufferView)[], options?: { type?: string }) {
    this.parts = parts;
    this.type = options?.type || '';
    MockBlob.lastInstance = this;
  }
}

const originalBlob = (global as any).Blob;
const originalCreateObjectURL = (window.URL as any).createObjectURL;
const originalRevokeObjectURL = (window.URL as any).revokeObjectURL;

const getCsvContent = () => {
  expect(MockBlob.lastInstance).not.toBeNull();
  return (MockBlob.lastInstance!.parts as string[]).join('');
};

describe('exportCsvFile', () => {
  let clickSpy: jest.SpyInstance;
  let clickedAnchor: HTMLAnchorElement | null;

  beforeEach(() => {
    MockBlob.lastInstance = null;
    clickedAnchor = null;
    (global as any).Blob = MockBlob;
    (window.URL as any).createObjectURL = jest.fn(() => 'blob:mock-url');
    (window.URL as any).revokeObjectURL = jest.fn();
    clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    clickSpy.mockRestore();
    (global as any).Blob = originalBlob;
    (window.URL as any).createObjectURL = originalCreateObjectURL;
    (window.URL as any).revokeObjectURL = originalRevokeObjectURL;
  });

  it('正确转义引号、逗号与换行（RFC 4180）', () => {
    const count = exportCsvFile(
      ['姓名', '备注'],
      [
        ['张三', '他说"你好"'],
        ['李四', 'a\n换行b'],
        ['王五', '普通,值'],
        ['赵六', '含"引号,和逗号'],
      ]
    );
    expect(count).toBe(4);
    const content = getCsvContent();
    // BOM 防中文乱码
    expect(content.startsWith('\ufeff')).toBe(true);
    const lines = content.replace(/^\ufeff/, '').split('\r\n');
    expect(lines).toEqual([
      '姓名,备注',
      '张三,"他说""你好"""',
      '李四,"a\n换行b"',
      '王五,"普通,值"',
      '赵六,"含""引号,和逗号"',
    ]);
  });

  it('公式注入防护：=、+、-、@、Tab 开头的字符串加单引号前缀', () => {
    exportCsvFile(['字段'], [['=1+1'], ['+SUM(A1)'], ['-5%'], ['@cmd'], ['\tcmd'], ['正常值']]);
    const lines = getCsvContent().replace(/^\ufeff/, '').split('\r\n');
    expect(lines[1]).toBe("'=1+1");
    expect(lines[2]).toBe("'+SUM(A1)");
    expect(lines[3]).toBe("'-5%");
    expect(lines[4]).toBe("'@cmd");
    expect(lines[5]).toBe("'\tcmd");
    expect(lines[6]).toBe('正常值');
  });

  it('负数数值类型不加公式前缀，保持数值原样', () => {
    exportCsvFile(['数值'], [[-5], [1.5]]);
    const lines = getCsvContent().replace(/^\ufeff/, '').split('\r\n');
    expect(lines[1]).toBe('-5');
    expect(lines[2]).toBe('1.5');
  });

  it('空数据与空表头自守卫，返回 0 且不抛错', () => {
    expect(exportCsvFile([], [])).toBe(0);
    expect(exportCsvFile([], [[]])).toBe(0);
    expect(exportCsvFile(['a'], [])).toBe(0);
  });

  it('null / undefined 单元格输出为空串', () => {
    exportCsvFile(
      ['a', 'b'],
      [
        [null, undefined],
        [1, 2],
      ]
    );
    const lines = getCsvContent().replace(/^\ufeff/, '').split('\r\n');
    expect(lines[1]).toBe(',');
    expect(lines[2]).toBe('1,2');
  });

  it('超过行数上限时截断，返回实际导出行数', () => {
    const rows = Array.from({ length: CSV_MAX_EXPORT_ROWS + 5 }, (_, i) => [i]);
    const count = exportCsvFile(['n'], rows);
    expect(count).toBe(CSV_MAX_EXPORT_ROWS);
    const lines = getCsvContent().replace(/^\ufeff/, '').split('\r\n');
    expect(lines).toHaveLength(CSV_MAX_EXPORT_ROWS + 1);
  });

  it('支持自定义文件名（写入 <a download>）', () => {
    clickSpy.mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchor = this;
    });
    exportCsvFile(['n'], [[1]], { fileName: '查询结果_123_20261218_093000.csv', maxRows: 1 });
    expect(clickedAnchor).not.toBeNull();
    expect((clickedAnchor as HTMLAnchorElement).download).toBe('查询结果_123_20261218_093000.csv');
  });

  it('downloadBlob 触发下载并写入文件名', () => {
    clickSpy.mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchor = this;
    });
    downloadBlob(new MockBlob(['内容'], { type: 'text/plain' }) as unknown as Blob, '测试.txt');
    expect(clickedAnchor).not.toBeNull();
    expect((clickedAnchor as HTMLAnchorElement).download).toBe('测试.txt');
  });

  it('buildExportFileName 生成 查询结果_[id_]<时间戳>.<ext>', () => {
    expect(buildExportFileName(123, 'xlsx')).toMatch(/^查询结果_123_\d{8}_\d{6}\.xlsx$/);
    expect(buildExportFileName(null, 'csv')).toMatch(/^查询结果_\d{8}_\d{6}\.csv$/);
    expect(buildExportFileName(undefined, 'csv')).toMatch(/^查询结果_\d{8}_\d{6}\.csv$/);
  });
});
