// 登录/用户密码加密(切片 p5-2;ADR 登记见 docs/plans/slices/p5-recon-slicing.md 签字点 6)。
// WebCrypto 无 ECB 模式,crypto-js 是唯一可行解(已是运行时依赖 ^4.2.0,数源编辑台先例)。
// 必须与 legacy utils/utils.ts:503-513 encryptPassword 同款:AES-ECB/PKCS7 + Utf8 key
// 'supersonic@2024'(后端 getUserWithPassword 把提交值当明文再加盐 PBKDF2 比对)。
// 注意与 features/database/password.ts 的 AESEncryptionUtil 版(hex 32 字节 KEY)是两套不同
// 密钥语义——数据库连接密码走后者,用户登录/注册/改密密码走本文件,勿混用。
import aes from 'crypto-js/aes';
import Utf8 from 'crypto-js/enc-utf8';
import Ecb from 'crypto-js/mode-ecb';
import Pkcs7 from 'crypto-js/pad-pkcs7';

const KEY = Utf8.parse('supersonic@2024');

/** 明文 → 后端可比对的前端 ECB 密文('123456'→'e6+jQ26AESREiBBuKM1u1A==' 固定可复用)。 */
export function encryptLoginPassword(plain: string): string {
  return aes.encrypt(plain, KEY, { mode: Ecb, padding: Pkcs7 }).toString();
}
