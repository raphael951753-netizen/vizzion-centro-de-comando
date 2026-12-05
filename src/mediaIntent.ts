const MEDIA_PATTERN = '(?:video|midia|anexo|imagem|foto)';
const VISUAL_VERB_PATTERN = '(?:analise|analisar|descreva|descrever|entenda|entender|assista|assistir|observe|observar|identifique|identificar|interprete|interpretar|resuma|resumir|veja|ver)';

export const asksForMediaCopy = (text: string) => {
  const normalized = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const explicitVisualAnalysis = new RegExp(`\\b${VISUAL_VERB_PATTERN}\\b[\\s\\S]{0,100}\\b${MEDIA_PATTERN}\\b`).test(normalized);
  const copyAboutMedia = new RegExp(`\\b(?:copy|legenda|descricao|caption|texto)\\b[\\s\\S]{0,50}\\b(?:sobre|basead[ao]|a partir d[oa]|este|esta|deste|desta)\\s+${MEDIA_PATTERN}\\b`).test(normalized);
  return explicitVisualAnalysis || copyAboutMedia;
};
