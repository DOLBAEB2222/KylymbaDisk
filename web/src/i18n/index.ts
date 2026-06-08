import { ru, type Translations } from './ru';

type Dict = { [K in keyof Translations]: Translations[K] };

const dictionaries: Record<string, Dict> = {
  ru: ru as Dict,
};

let currentLang = 'ru';

export function setLang(lang: string): void {
  if (dictionaries[lang]) currentLang = lang;
}

export function getLang(): string {
  return currentLang;
}

export function t<K extends keyof Translations>(section: K): Translations[K] {
  return dictionaries[currentLang]?.[section] ?? dictionaries.ru[section];
}

export function tKey(path: string): string {
  const parts = path.split('.');
  let cur: any = dictionaries[currentLang] ?? dictionaries.ru;
  for (const p of parts) {
    if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
    else return path;
  }
  return typeof cur === 'string' ? cur : path;
}
