// 数据库连接密码加密(切片 p2-2;任务包 §0.b-2)。
// 必须与后端 AESEncryptionUtil.aesDecryptECB 同款:AES-256-ECB/PKCS7 + 固定 hex KEY。
// 旧版 CryptoJS WordArray('supersonic@2024') 密钥与后端不兼容(双向 ERR_OSSL_BAD_DECRYPT),
// 属预存断链;本 util 仍是纯加密路径——前端不实现任何解密(任务包红线③)。
// key 传 WordArray(Hex.parse)而非字符串,避开 crypto-js passphrase(salt)模式,保证 ECB 确定性。
import aes from 'crypto-js/aes';
import Hex from 'crypto-js/enc-hex';
import Ecb from 'crypto-js/mode-ecb';
import Pkcs7 from 'crypto-js/pad-pkcs7';

// 与 common/src/main/java/.../AESEncryptionUtil.java KEY 常量一致(32 字节 hex)
const KEY = Hex.parse('9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08');

/** 明文 → 后端可解的 ECB 密文(ECB 无 IV:同明文同密文,单测可断言精确值)。 */
export function encryptPassword(plain: string): string {
  return aes.encrypt(plain, KEY, { mode: Ecb, padding: Pkcs7 }).toString();
}
