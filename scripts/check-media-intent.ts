import { asksForMediaCopy } from '../src/mediaIntent';

const cases: Array<[string, boolean]> = [
  ['publique este vídeo no Facebook', false],
  ['gere uma copy para o produto e publique o vídeo', false],
  ['analise este vídeo e publique no Facebook', true],
  ['descreva o vídeo e gere uma legenda', true],
  ['crie uma copy sobre este vídeo', true],
  ['publique esta foto com a copy do catálogo', false],
  ['entenda a imagem antes de escrever o texto', true],
];

for (const [text, expected] of cases) {
  const actual = asksForMediaCopy(text);
  if (actual !== expected) {
    throw new Error(`Intenção incorreta para "${text}": esperado ${expected}, obtido ${actual}`);
  }
}

console.log(`Regra de intenção visual: ${cases.length} casos passaram.`);
