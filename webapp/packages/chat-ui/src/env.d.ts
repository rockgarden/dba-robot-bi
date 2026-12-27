// chat-ui 环境类型：CSS side-effect import 声明（chat.tsx import './chat.css'）。
// 不依赖 vite/client（本包不装 vite），消费方（console/vitest）各自有完整管线。
declare module '*.css';
