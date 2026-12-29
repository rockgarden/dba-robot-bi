// 统一重导出 shared/api/client 单一实现，保持所有业务域共享同一个 ApiError 实例与 401/403 拦截器。
export {
  ApiError,
  apiGet,
  apiPost,
  request,
  type ResultEnvelope,
  type UnifiedRequestInit,
} from '../shared/api/client';
