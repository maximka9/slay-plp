export const MiB = 1024 ** 2;
export const imageMaxBytes = 4 * MiB;
export const clipMaxBytes = 10 * MiB;

export function clipSizeMessage(maxBytes: number) {
  return `Видео должно быть не больше ${maxBytes / MiB} МиБ. Сожмите файл или используйте внешний видеохостинг.`;
}
