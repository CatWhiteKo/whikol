export type AttachmentPart = { type: 'text'; text: string } |
  { type: 'image'; source: { type: 'base64'; mediaType: string; data: string } };

export interface DraftAttachment {
  id: string;
  name: string;
  part: AttachmentPart;
}

const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const textExtension = /\.(txt|md|csv|tsv|json|xml|ya?ml|log|toml|ini|js|jsx|ts|tsx|py|rs|css|html|sql)$/i;
export const attachmentAccept = 'image/png,image/jpeg,image/gif,image/webp,text/*,.md,.csv,.tsv,.json,.xml,.yaml,.yml,.log,.toml,.ini,.js,.jsx,.ts,.tsx,.py,.rs,.css,.html,.sql';

export class AttachmentError extends Error {
  constructor(readonly reason: 'size' | 'unsupported' | 'invalidText', readonly fileName: string) {
    super(reason);
  }
}

export async function readAttachment(file: File): Promise<DraftAttachment> {
  const isImage = imageTypes.has(file.type);
  if (!isImage && !file.type.startsWith('text/') && !textExtension.test(file.name)) {
    throw new AttachmentError('unsupported', file.name);
  }
  // 图片转为 Base64 后还会变大，先限制原始字节数，再分配预览与传输所需的内存。
  if (file.size > (isImage ? 5 * 1024 * 1024 : 256 * 1024)) throw new AttachmentError('size', file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let part: AttachmentPart;
  if (isImage) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    part = { type: 'image', source: { type: 'base64', mediaType: file.type, data: btoa(binary) } };
  } else {
    // 用严格解码拒绝伪装成文本的二进制文件，防止不可读数据进入模型上下文。
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new AttachmentError('invalidText', file.name); }
    if (text.includes('\0')) throw new AttachmentError('invalidText', file.name);
    part = { type: 'text', text: `${file.name}\n\n${text}` };
  }
  return { id: crypto.randomUUID(), name: file.name, part };
}
