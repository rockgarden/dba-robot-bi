import {
  LLM_API_KEY_MASK,
  buildLlmJsonChanges,
  parseLlmJsonConnections,
  stringifyLlmJsonConnections,
} from './llmJsonConfig';

const baseConfig = {
  provider: 'OPEN_AI',
  baseUrl: 'http://10.8.51.99:8002/v1',
  modelName: 'deepseek-v4-flash',
  apiKey: 'sk-should-not-be-visible',
  temperature: 0.2,
  timeOut: 60,
  enableThinking: true,
};

describe('llmJsonConfig', () => {
  it('serializes editable connection fields only and masks existing API keys', () => {
    const text = stringifyLlmJsonConnections([
      {
        id: 7,
        name: 'honghu.eastcom',
        description: '内网模型',
        createdAt: '2026-12-22',
        admin: 'admin',
        viewers: ['bob'],
        isOpen: 1,
        config: { ...baseConfig, unknownFutureField: 'ignored' },
      },
    ]);
    const parsed = JSON.parse(text);

    expect(parsed).toEqual([
      {
        id: 7,
        name: 'honghu.eastcom',
        description: '内网模型',
        config: {
          provider: 'OPEN_AI',
          baseUrl: 'http://10.8.51.99:8002/v1',
          apiKey: LLM_API_KEY_MASK,
          modelName: 'deepseek-v4-flash',
          temperature: 0.2,
          timeOut: 60,
          enableThinking: true,
        },
      },
    ]);
    expect(text).not.toContain('sk-should-not-be-visible');
    expect(text).not.toContain('createdAt');
    expect(text).not.toContain('unknownFutureField');
  });

  it('parses the native connection array and preserves JSON value types', () => {
    const result = parseLlmJsonConnections(
      JSON.stringify([
        {
          id: 1,
          name: '  primary  ',
          description: 'desc',
          config: {
            provider: ' OPEN_AI ',
            baseUrl: ' http://localhost:8000/v1 ',
            modelName: ' model-a ',
            apiKey: LLM_API_KEY_MASK,
            temperature: 0.7,
            timeOut: 60,
            enableThinking: true,
            maxRetries: 2,
          },
        },
        {
          name: 'local',
          config: {
            provider: 'OLLAMA',
            baseUrl: 'http://localhost:11434',
            modelName: 'qwen3',
          },
        },
      ]),
    );

    expect(result[0]).toMatchObject({
      id: 1,
      name: 'primary',
      config: {
        provider: 'OPEN_AI',
        baseUrl: 'http://localhost:8000/v1',
        modelName: 'model-a',
        temperature: 0.7,
        enableThinking: true,
        maxRetries: 2,
      },
    });
    expect(result[1].id).toBeUndefined();
    expect(typeof result[1].config.enableThinking).toBe('undefined');
  });

  it('rejects non-array input, sample VS Code vendor fields and unknown config fields', () => {
    expect(() => parseLlmJsonConnections('{ "name": "x" }')).toThrow('最外层必须是连接数组');
    expect(() =>
      parseLlmJsonConnections(
        JSON.stringify([{ name: 'x', vendor: 'customendpoint', models: [] }]),
      ),
    ).toThrow('不支持的字段 "vendor"');
    expect(() =>
      parseLlmJsonConnections(
        JSON.stringify([
          {
            name: 'x',
            config: { provider: 'OPEN_AI', baseUrl: 'http://x', modelName: 'x', foo: 1 },
          },
        ]),
      ),
    ).toThrow('config 包含不支持的字段 "foo"');
  });

  it('rejects invalid field types, unsupported provider and masked keys on new connections', () => {
    expect(() =>
      parseLlmJsonConnections(
        JSON.stringify([
          {
            name: 'x',
            config: {
              provider: 'OPEN_AI',
              baseUrl: 'http://x',
              modelName: 'x',
              enableThinking: 'true',
            },
          },
        ]),
      ),
    ).toThrow('config.enableThinking 必须是布尔值');
    expect(() =>
      parseLlmJsonConnections(
        JSON.stringify([
          {
            name: 'x',
            config: { provider: 'customendpoint', baseUrl: 'http://x', modelName: 'x' },
          },
        ]),
      ),
    ).toThrow('config.provider 不受支持');
    expect(() =>
      parseLlmJsonConnections(
        JSON.stringify([
          {
            name: 'x',
            config: {
              provider: 'OPEN_AI',
              baseUrl: 'http://x',
              modelName: 'x',
              apiKey: LLM_API_KEY_MASK,
            },
          },
        ]),
      ),
    ).toThrow('新增连接不能使用 API Key 占位符');
    expect(() =>
      parseLlmJsonConnections(
        JSON.stringify([
          { id: 1, name: 'a', config: baseConfig },
          { id: 1, name: 'b', config: baseConfig },
        ]),
      ),
    ).toThrow('重复出现');
  });

  it('computes a preview from the loaded baseline and only deletes baseline ids removed from text', () => {
    const baseline = [
      { id: 1, name: 'one', description: '', config: baseConfig },
      { id: 2, name: 'two', description: '', config: { ...baseConfig, modelName: 'm2' } },
    ];
    const unchanged = parseLlmJsonConnections(stringifyLlmJsonConnections([baseline[0]]));
    expect(buildLlmJsonChanges(baseline, unchanged)).toEqual({
      added: 0,
      updated: 0,
      unchanged: 1,
      deleted: 1,
      deleteIds: [2],
    });

    const edited = parseLlmJsonConnections(
      JSON.stringify([
        {
          id: 1,
          name: 'one',
          description: 'changed',
          config: { ...baseConfig, temperature: 0.5 },
        },
        { name: 'new one', config: baseConfig },
        { id: 99, name: 'from another session', config: baseConfig },
      ]),
    );
    expect(buildLlmJsonChanges(baseline, edited)).toEqual({
      added: 1,
      updated: 2,
      unchanged: 0,
      deleted: 1,
      deleteIds: [2],
    });
  });
});
