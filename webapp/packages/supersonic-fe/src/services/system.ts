import request from 'umi-request';

export function testLLMConn(data: any) {
  return request(`${process.env.CHAT_API_BASE_URL}model/testConnection`, {
    method: 'POST',
    data,
  });
}

export function debugLLMConn(data: any): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}model/debugConnection`, {
    method: 'POST',
    data,
  });
}

export function getLlmUsages(): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}model/usages`, {
    method: 'GET',
  });
}

export function getLlmModelTypeList(): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}model/getModelTypeList`, {
    method: 'GET',
  });
}

export function getLlmModelAppList(): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}model/getModelAppList`, {
    method: 'GET',
  });
}

export function getLlmList(): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}model/getModelList`, {
    method: 'GET',
  });
}

export function getLlmConfig(): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}model/getModelParameters`, {
    method: 'GET',
  });
}

export function getLlmJsonConfig(): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}model/json`, {
    method: 'GET',
  });
}

export function saveLlmJsonConfig(data: any): Promise<any> {
  return request(`${process.env.CHAT_API_BASE_URL}model/json`, {
    method: 'PUT',
    data,
  });
}
