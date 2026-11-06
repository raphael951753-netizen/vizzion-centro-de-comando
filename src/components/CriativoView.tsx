import React, { useMemo, useState } from 'react';
import { Sparkles, Wand2, Search, X, Check } from 'lucide-react';
import { Product } from '../types';
import { supabaseAiRequest } from '../functions';

interface CriativoViewProps { products: Product[]; projectId: string; }

export const CriativoView: React.FC<CriativoViewProps> = ({ products, projectId }) => {
  const scopedProducts = useMemo(() => projectId === 'proj-vizzion' ? products : products.filter((product) => product.projectId === projectId), [products, projectId]);
  const [search, setSearch] = useState('');
  const [openPicker, setOpenPicker] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creativeType, setCreativeType] = useState<'hooks' | 'script' | 'media'>('hooks');
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const selectedProducts = scopedProducts.filter((product) => selectedIds.includes(product.id));

  const results = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return scopedProducts.slice(0, 12);
    return scopedProducts.filter((product) => `${product.title} ${product.category} ${product.store}`.toLowerCase().includes(query)).slice(0, 12);
  }, [scopedProducts, search]);

  const toggleProduct = (id: string) => setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);

  const productData = JSON.stringify(selectedProducts.map(({ id, title, price, oldPrice, category, store, url }) => ({ id, title, price, oldPrice, category, store, affiliateUrl: url })));

  const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error || new Error('Não foi possível ler a imagem do produto.'));
    reader.readAsDataURL(file);
  });

  const fetchProductImages = async () => {
    const images: { mimeType: string; data: string }[] = [];
    for (const product of selectedProducts.slice(0, 3)) {
      const candidates = [product.image, product.productUrl || product.url].filter(Boolean);
      for (const candidate of candidates) {
        try {
          const response = await fetch(candidate, { credentials: 'include' });
          if (!response.ok) continue;
          const blob = await response.blob();
          if (blob.type.startsWith('image/') && blob.size < 6_000_000) {
            images.push({ mimeType: blob.type, data: await readBase64(new File([blob], 'ref', { type: blob.type })) });
            break;
          }
          if (blob.type.startsWith('text/')) {
            const html = await blob.text();
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const og = doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content');
            if (og) { candidates.unshift(new URL(og, candidate).href); continue; }
          }
        } catch { /* próxima candidata */ }
      }
    }
    return images;
  };

  const downloadBase64Image = (base64: string, mimeType: string) => {
    const link = document.createElement('a');
    link.href = `data:${mimeType};base64,${base64}`;
    link.download = `vizzion-criativo-${Date.now()}.${mimeType.includes('jpeg') ? 'jpg' : 'png'}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const generate = async () => {
    if (!selectedProducts.length) return setText('Selecione pelo menos um produto do catálogo.');
    setLoading(true);
    try {
      if (creativeType === 'media') {
        const data = await supabaseAiRequest('/ai/generate', {
          type: 'media',
          prompt: 'Crie a descrição de uma imagem promocional única combinando os produtos selecionados em uma só composição (elementos, ambientação, cores, espaço para texto) e um texto de copy curto para a arte com a chamada e os links de afiliado dos respectivos produtos. Use somente os dados abaixo, não invente preço ou desconto. Retorne em duas seções: "DESCRIÇÃO DA IMAGEM:" e "COPY:". Dados: ' + productData,
        });
        const raw = String(data?.text || 'O Gemini não retornou conteúdo.');
        setText(raw);
        const description = raw.split('COPY:')[0].replace('DESCRIÇÃO DA IMAGEM:', '').trim().slice(0, 800);
        setGeneratingImage(true);
        try {
          // Baixa as fotos reais dos produtos e envia como referência visual ao modelo de imagem.
          const refs = await fetchProductImages();
          const image = await supabaseAiRequest('/ai/generate-image', {
            prompt: 'Gere UMA imagem promocional de e-commerce em alta qualidade combinando visualmente os produtos das imagens de referência numa única composição promocional (ambientação, cores e espaço para o texto da copy). Descrição da cena: ' + description,
            images: refs,
          });
          if (image?.imageBase64) {
            setImageUrl(`data:${image.mimeType || 'image/png'};base64,${image.imageBase64}`);
            downloadBase64Image(image.imageBase64, image.mimeType || 'image/png');
          } else {
            setImageUrl('');
          }
        } finally { setGeneratingImage(false); }
        return;
      }
      const format = creativeType === 'hooks' ? '5 ganchos virais curtos' : 'roteiro de vídeo de 20 a 30 segundos';
      const data = await supabaseAiRequest('/ai/generate', { type: creativeType, prompt: 'Crie ' + format + ' para os produtos selecionados. Use somente os dados abaixo, não invente características, preço ou desconto. Retorne texto editável em português brasileiro. Produtos: ' + productData });
      setText(String(data?.text || 'O Gemini não retornou conteúdo.'));
    } catch (error: any) { setText(error?.message || 'Não foi possível gerar o criativo.'); }
    finally { setLoading(false); }
  };

  return <div className="space-y-6">
    <div className="p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a]"><div className="flex items-center gap-2"><Sparkles className="w-5 h-5 text-[#13e1d3]" /><h1 className="text-xl font-bold text-white">Criativo</h1></div><p className="text-xs text-slate-400 mt-1">Gere ganchos, roteiros e briefings de mídia usando produtos reais do catálogo.</p></div>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-1 rounded-2xl bg-[#121922] border border-[#1f2b3a] p-4 space-y-3">
        <h2 className="text-sm font-bold text-white">Produtos do catálogo</h2>
        {selectedProducts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selectedProducts.map((product) => (
              <button key={product.id} type="button" onClick={() => toggleProduct(product.id)} className="px-2 py-1 rounded-lg bg-[#1768ff]/20 border border-[#1768ff]/40 text-[10px] text-white flex items-center gap-1 cursor-pointer max-w-full">
                <span className="truncate max-w-[140px]">{product.title}</span><X className="w-3 h-3 shrink-0" />
              </button>
            ))}
          </div>
        )}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input value={search} onChange={(event) => { setSearch(event.target.value); setOpenPicker(true); }} onFocus={() => setOpenPicker(true)} placeholder="Buscar produtos..." className="w-full bg-[#0c1219] border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#13e1d3]" />
        </div>
        {openPicker && (
          <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-800 bg-[#0c1219] divide-y divide-slate-800">
            {results.length ? results.map((product) => (
              <button key={product.id} type="button" onClick={() => toggleProduct(product.id)} className="w-full text-left px-3 py-2 flex items-center gap-2 hover:bg-[#141d28] cursor-pointer">
                {selectedIds.includes(product.id) ? <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <span className="w-3.5 h-3.5 rounded border border-slate-600 shrink-0" />}
                <span className="text-xs text-slate-200 truncate">{product.title}</span>
                <span className="ml-auto text-[10px] text-emerald-400 shrink-0">R$ {product.price.toFixed(2)}</span>
              </button>
            )) : <div className="px-3 py-3 text-xs text-slate-500">Nenhum produto encontrado neste projeto.</div>}
          </div>
        )}
        <select value={creativeType} onChange={(event) => setCreativeType(event.target.value as typeof creativeType)} className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"><option value="hooks">5 ganchos virais</option><option value="script">Roteiro de vídeo</option><option value="media">Mídia personalizada</option></select>
        <button onClick={() => void generate()} disabled={loading || generatingImage} className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"><Wand2 className="w-4 h-4" />{loading || generatingImage ? 'Gerando...' : 'Gerar com IA'}</button>
      </div>
      <div className="lg:col-span-2 rounded-2xl bg-[#121922] border border-[#1f2b3a] p-4 space-y-3">
        {imageUrl && <img src={imageUrl} alt="Prévia da mídia gerada" className="w-full max-h-72 object-contain rounded-xl border border-slate-800 bg-[#0c1219]" />}
        <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="O resultado editável aparecerá aqui..." className="w-full min-h-[300px] resize-y bg-[#0c1219] border border-slate-700 rounded-xl p-4 text-sm text-slate-200 outline-none focus:border-[#13e1d3]" />
      </div>
    </div>
  </div>;
};
