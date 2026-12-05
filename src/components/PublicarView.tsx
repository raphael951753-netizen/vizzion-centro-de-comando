import React, { useState } from 'react';
import { 
  Send, 
  Sparkles, 
  Copy, 
  Check, 
  Calendar, 
  Clock, 
  Image, 
  Video, 
  Share2, 
  Instagram, 
  CheckCircle2, 
  Layers,
  Facebook,
  Link as LinkIcon,
  MessageCircle,
  FileText,
  X,
  Play
} from 'lucide-react';
import { Product, PostSchedule } from '../types';
import { downloadProductMedia, getNetworkCopyText, publishPost, VIZZION_API_URL, getVizzionAccessToken } from '../functions';

interface PublicarViewProps {
  products: Product[];
  schedules: PostSchedule[];
  onAddSchedule: (schedule: PostSchedule) => Promise<void>;
  onPostPublished: (post: PostSchedule) => void;
  onDeleteSchedule: (postId: string) => void;
  onRefreshScheduleMedia: (postId: string) => Promise<string>;
  onProcessQueue: () => Promise<string>;
}

type MediaSource = 'photo' | 'video' | 'product';
const PHOTO_NETWORKS = ['facebook_feed', 'facebook_marketplace', 'instagram', 'tiktok'];
const VIDEO_NETWORKS = [...PHOTO_NETWORKS, 'youtube'];

export const PublicarView: React.FC<PublicarViewProps> = ({
  products,
  schedules,
  onAddSchedule,
  onPostPublished,
  onDeleteSchedule,
  onRefreshScheduleMedia,
  onProcessQueue,
}) => {
  const [selectedProduct, setSelectedProduct] = useState<string>(products[0]?.id || '');
  const [selectedNetworks, setSelectedNetworks] = useState<string[]>(['facebook_feed', 'instagram']);
  const [textByNetwork, setTextByNetwork] = useState<Record<string, string>>({});
  const [copyNetwork, setCopyNetwork] = useState('facebook_feed');
  const [mediaSource, setMediaSource] = useState<MediaSource>('product');
  const [uploadedMedia, setUploadedMedia] = useState<File | null>(null);
  const [copyType, setCopyType] = useState<'caption' | 'hooks' | 'script'>('caption');
  const [previewRetries, setPreviewRetries] = useState<Record<string, boolean>>({});
  const [messageText, setMessageText] = useState<string>(
    products[0] 
      ? `🔥 OFERTA RELÂMPAGO!\n\n${products[0].title}\n💰 De R$ ${(products[0].oldPrice || products[0].price * 1.2).toFixed(2)} por apenas R$ ${products[0].price.toFixed(2)}!\n\n👉 Garanta já no link oficial de afiliado: ${products[0].url}\n\n#oferta #desconto #${products[0].store.toLowerCase().replace(/\s+/g, '')}`
      : ''
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isProcessingQueue, setIsProcessingQueue] = useState(false);
  const [copied, setCopied] = useState(false);
  const [scheduleTime, setScheduleTime] = useState('18:00');
  const [scheduleDate, setScheduleDate] = useState(() => {
    const d = new Date();
    return d.toISOString().slice(0, 10);
  });

  const currProd = products.find(p => p.id === selectedProduct) || products[0];

  const handleProcessQueue = async () => {
    if (isProcessingQueue) return;
    setIsProcessingQueue(true);
    try {
      const message = await onProcessQueue();
      alert(message);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Não foi possível processar a fila.');
    } finally {
      setIsProcessingQueue(false);
    }
  };

  const availableNetworks = [
    { id: 'facebook_feed', label: 'Facebook Feed (Perfil / Página)', icon: 'facebook' },
    { id: 'facebook_marketplace', label: 'Facebook Marketplace', icon: 'facebook' },
    { id: 'instagram', label: 'Instagram (Feed & Reels)', icon: 'instagram' },
    { id: 'tiktok', label: 'TikTok Studio', icon: 'tiktok' },
    { id: 'youtube', label: 'YouTube Studio', icon: 'youtube' },
  ];

  const visibleNetworkIds = mediaSource === 'photo' ? PHOTO_NETWORKS : VIDEO_NETWORKS;
  const visibleNetworks = availableNetworks.filter((network) => visibleNetworkIds.includes(network.id));
  const missingCopyNetworks = () => selectedNetworks.filter((network) =>
    !getNetworkCopyText(messageText, textByNetwork, network).trim());

  React.useEffect(() => {
    if (selectedNetworks.includes(copyNetwork)) return;
    const nextNetwork = selectedNetworks[0] || '';
    setCopyNetwork(nextNetwork);
    setMessageText(textByNetwork[nextNetwork] || '');
  }, [selectedNetworks, copyNetwork, textByNetwork]);

  const changeMediaSource = (source: MediaSource) => {
    setMediaSource(source);
    setUploadedMedia(null);
    const allowed = source === 'photo' ? PHOTO_NETWORKS : VIDEO_NETWORKS;
    const nextNetworks = selectedNetworks.filter((network) => allowed.includes(network));
    setSelectedNetworks(nextNetworks);
    setTextByNetwork((copies) => Object.fromEntries(Object.entries(copies).filter(([network]) => nextNetworks.includes(network))));
  };

  const toggleNetwork = (netId: string) => {
    if (netId === '__unsupported__') {
      Promise.resolve().catch((error: any) => {
        alert(error?.message || 'Nao foi possivel abrir a rede no navegador.');
      });
    }
    const next = selectedNetworks.includes(netId)
      ? selectedNetworks.filter((network) => network !== netId)
      : [...selectedNetworks, netId];
    setSelectedNetworks(next);
    if (!next.includes(netId)) {
      setTextByNetwork((copies) => {
        const updated = { ...copies };
        delete updated[netId];
        return updated;
      });
    }
  };

  const handleGenerateCopy = async () => {
    if (!currProd) return;
    if (!selectedNetworks.length) {
      alert('Selecione pelo menos uma rede para gerar as copies.');
      return;
    }
    setIsGenerating(true);
    setCopied(false);

    try {
      const generatedCopies: Record<string, string> = {};
      for (const network of selectedNetworks) {
        const networkLabel = availableNetworks.find((item) => item.id === network)?.label || network;
        const distributionRules: Record<string, string> = {
          instagram: 'Não coloque URL na legenda. Direcione para o link da bio e convide a pessoa a comentar EU QUERO para receber o link no privado.',
          tiktok: 'Não coloque URL na legenda. Direcione para o link da bio e convide a pessoa a comentar EU QUERO para receber o link no privado.',
          facebook_feed: `Pode incluir o link oficial ${currProd.url} na descrição. Também use CTA para o link da bio ou para comentar EU QUERO e receber o link no privado.`,
          facebook_marketplace: 'Escreva como anúncio do Facebook Marketplace. Não use URL externa, link de afiliado nem termos de afiliado; destaque produto e condição cadastrada e convide a pessoa a falar pelo Messenger.',
          youtube: `Inclua o link oficial ${currProd.url} na descrição e use uma chamada clara para visitar o link.`,
        };
        const prompt = `Você é o redator de alta conversão da Vizzion IA. Crie uma publicação específica para ${networkLabel}.
Produto: "${currProd.title}"
Marketplace: ${currProd.store}
Preço Atual: R$ ${currProd.price.toFixed(2)}
Preço Anterior: R$ ${(currProd.oldPrice || currProd.price * 1.25).toFixed(2)}
Link de Afiliado Oficial: ${currProd.url}
Formato Solicitado: ${copyType === 'caption' ? 'Legenda magnética completa com ganchos, emojis e chamada para ação (CTA)' : copyType === 'hooks' ? '5 Ganchos virais curtos para início de vídeo ou post' : 'Roteiro narrativo dinâmico de 20 a 30 segundos'}
Rede destino: ${networkLabel}
Regra obrigatória para esta rede: ${distributionRules[network] || 'Use CTA adequado à rede.'}

Retorne somente o texto pronto para publicação nesta rede, com formatação atrativa e sem mencionar as regras.`;

        const res = await fetch(`${VIZZION_API_URL}/ai/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getVizzionAccessToken()}` },
          body: JSON.stringify({ prompt, type: copyType })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !String(data?.text || '').trim()) {
          throw new Error(data?.error || `A IA não retornou copy para ${networkLabel}.`);
        }
        const generatedText = String(data.text).trim();
        if (generatedText.length > 3000) {
          throw new Error(`A copy de ${networkLabel} excedeu 3.000 caracteres. Reduza o formato escolhido e tente novamente.`);
        }
        generatedCopies[network] = generatedText;
      }
      setTextByNetwork((previous) => ({ ...previous, ...generatedCopies }));
      const visibleCopyNetwork = selectedNetworks.includes(copyNetwork) ? copyNetwork : selectedNetworks[0];
      setCopyNetwork(visibleCopyNetwork);
      setMessageText(generatedCopies[visibleCopyNetwork] || '');
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Não foi possível gerar as copies com a IA.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleInsertAffiliateLink = () => {
    if (!currProd) return;
    const snippet = ['instagram', 'tiktok'].includes(copyNetwork)
      ? '\n\n🔗 Acesse pelo link da bio ou comente EU QUERO para receber o link no privado.'
      : copyNetwork === 'facebook_marketplace'
        ? '\n\n💬 Fale comigo pelo Messenger para saber mais.'
        : `\n\n👉 Link Oficial (${currProd.store}): ${currProd.url}`;
    const next = messageText + snippet;
    setMessageText(next);
    if (copyNetwork) setTextByNetwork((copies) => ({ ...copies, [copyNetwork]: next }));
  };

  const handleSchedulePost = async () => {
    if (!messageText.trim()) {
      alert('Por favor, escreva ou gere o texto da publicação primeiro.');
      return;
    }
    const missingCopies = missingCopyNetworks();
    if (missingCopies.length) {
      alert(`Crie ou escreva uma copy para cada rede selecionada. Falta: ${missingCopies.join(', ')}.`);
      return;
    }

    try {
      let mediaFile = mediaSource !== 'product' ? uploadedMedia : null;
      if (!mediaFile && currProd?.image) {
        const mediaResponse = await fetch(currProd.image);
        if (!mediaResponse.ok) throw new Error('Não foi possível baixar a mídia do produto para o agendamento.');
        const mediaBlob = await mediaResponse.blob();
        const extension = mediaBlob.type.split('/')[1] || 'jpg';
        mediaFile = new File([mediaBlob], `${currProd.id}.${extension}`, { type: mediaBlob.type || 'image/jpeg' });
      }
      if (!mediaFile) throw new Error('O agendamento precisa de uma foto ou vídeo.');
      const newPost: PostSchedule = {
        id: 'post-' + Date.now(),
        projectId: currProd?.projectId || 'proj-meli',
        networks: selectedNetworks as any,
        text: messageText,
        textByNetwork,
        mediaType: mediaFile.type.startsWith('video/') ? 'video' : 'image',
        mediaFile,
        runAt: `${scheduleDate} às ${scheduleTime}`,
        status: 'scheduled'
      };

      await onAddSchedule(newPost);
      alert('Publicação agendada com sucesso na fila do Centro de Comando!');
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Não foi possível agendar a publicação.');
    }
  };

  const handleLegacyPublishInTabs = async (autoPost: boolean) => {
    if (!currProd?.image) {
      alert('O produto selecionado não possui uma mídia no catálogo.');
      return;
    }
    if (!selectedNetworks.length) {
      alert('Selecione pelo menos uma rede para publicar.');
      return;
    }
    const missingCopies = missingCopyNetworks();
    if (missingCopies.length) {
      alert(`Crie ou escreva uma copy para cada rede selecionada. Falta: ${missingCopies.join(', ')}.`);
      return;
    }

    setIsPublishing(true);
    try {
      const mediaResponse = await fetch(currProd.image);
      if (!mediaResponse.ok) throw new Error('Não foi possível baixar a mídia do catálogo.');
      const mediaBlob = await mediaResponse.blob();
      const extension = mediaBlob.type.split('/')[1] || 'jpg';
      const mediaFile = new File([mediaBlob], `${currProd.id}.${extension}`, {
        type: mediaBlob.type || 'image/jpeg'
      });
      const publishNetworks = selectedNetworks;
      const results = publishNetworks.length ? await publishPost({
        text: messageText,
      textByNetwork,
        networks: publishNetworks,
        files: [mediaFile],
        title: currProd.title,
        autoPost,
        managedQueueTab: autoPost,
      }) : {};
      const values = Object.values(results);
      const successCount = values.filter((result: any) => result.success).length;
      const errorCount = values.length - successCount;
      if (!successCount && selectedNetworks.length === 0) {
        alert('A rede foi aberta. A publicacao automatica sera configurada depois dos seletores.');
        return;
      }
      if (!successCount) throw new Error('Nenhuma rede confirmou o preparo da publicação.');
      alert(autoPost
        ? `Publicação enviada para finalização em ${successCount} rede(s).${errorCount ? ` ${errorCount} rede(s) falharam.` : ''}`
        : `Publicação preparada em ${successCount} rede(s). Revise e finalize nas abas abertas.${errorCount ? ` ${errorCount} rede(s) falharam.` : ''}`);
    } catch (error: any) {
      alert(error?.message || 'Não foi possível preparar a publicação nas abas.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handlePublishInTabs = async (autoPost: boolean) => {
    if (!selectedNetworks.length) {
      alert('Selecione pelo menos uma rede para publicar.');
      return;
    }
    const missingCopies = missingCopyNetworks();
    if (missingCopies.length) {
      alert(`Crie ou escreva uma copy para cada rede selecionada. Falta: ${missingCopies.join(', ')}.`);
      return;
    }
    setIsPublishing(true);
    try {
      if (mediaSource !== 'product' && !uploadedMedia) throw new Error('Selecione o arquivo de foto ou video antes de publicar.');
      if (mediaSource === 'product' && !currProd) throw new Error('Selecione um produto do catalogo.');
      let files: File[];
      if (mediaSource === 'product') {
        const destinationUrl = currProd.productUrl || currProd.url;
        window.open(destinationUrl, '_blank', 'noopener,noreferrer');
        files = await downloadProductMedia(destinationUrl, currProd.image, currProd.id);
      } else {
        files = [uploadedMedia as File];
      }
      const photos = files.filter((file) => file.type.startsWith('image/'));
      const videos = files.filter((file) => file.type.startsWith('video/'));
      if (!photos.length && !videos.length) throw new Error('O arquivo nao e uma foto ou video valido.');
      const groups = photos.length && videos.length
        ? [
          { files: photos, networks: selectedNetworks.filter((network) => PHOTO_NETWORKS.includes(network)) },
          { files: videos, networks: selectedNetworks.filter((network) => VIDEO_NETWORKS.includes(network)) },
        ]
        : [{ files, networks: selectedNetworks.filter((network) => (videos.length ? VIDEO_NETWORKS : PHOTO_NETWORKS).includes(network)) }];
      const results: Record<string, any> = {};
      for (const group of groups) {
        if (!group.files.length || !group.networks.length) continue;
        Object.assign(results, await publishPost({
          text: messageText,
          textByNetwork,
          networks: group.networks,
          files: group.files,
          title: currProd?.title || '',
          autoPost,
          managedQueueTab: autoPost,
        }));
      }
      const values = Object.values(results);
      const successCount = values.filter((result: any) => result.success).length;
      const errorCount = values.length - successCount;
      if (!successCount) throw new Error('Nenhuma rede confirmou o preparo da publicacao.');
      if (autoPost) {
        onPostPublished({
          id: `published-${Date.now()}`,
          projectId: currProd?.projectId || 'proj-vizzion',
          networks: Object.entries(results).filter(([, result]: any) => result.success).map(([network]) => network) as PostSchedule['networks'],
          text: messageText,
          mediaType: videos.length ? 'video' : 'image',
          mediaUrl: mediaSource === 'product' ? currProd?.image : uploadedMedia ? URL.createObjectURL(uploadedMedia) : undefined,
          runAt: new Date().toLocaleString('pt-BR'),
          status: 'published'
        });
      }
      alert(autoPost
        ? `Publicacao enviada para finalizacao em ${successCount} rede(s).${errorCount ? ` ${errorCount} rede(s) falharam.` : ''}`
        : `Publicacao preparada em ${successCount} rede(s). Revise e finalize nas abas abertas.${errorCount ? ` ${errorCount} rede(s) falharam.` : ''}`);
    } catch (error: any) {
      alert(error?.message || 'Nao foi possivel preparar a publicacao nas abas.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleCopyText = () => {
    navigator.clipboard.writeText(messageText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpenMarketplaceDirectly = () => {
    window.open('https://www.facebook.com/marketplace/create/item', '_blank');
  };

  const refreshPreview = async (post: PostSchedule) => {
    if (previewRetries[post.id]) return;
    setPreviewRetries((previous) => ({ ...previous, [post.id]: true }));
    try {
      await onRefreshScheduleMedia(post.id);
    } catch (error) {
      console.error(`[Vizzion] Não foi possível atualizar a miniatura do agendamento ${post.id}:`, error);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Central de Publicação & Redes Sociais</h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#1768ff]/20 text-[#1768ff] border border-[#1768ff]/30">
              Vizzion IA
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Escreva diretamente, customize com links de afiliado ou gere legendas magnéticas com a Vizzion IA para Facebook Feed, Marketplace, Instagram, TikTok e WhatsApp.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Composer Form (Always with editable text area!) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#13e1d3]" />
                1. Selecionar Produto & Redes de Destino
              </h3>
            </div>

            {/* Product Picker */}
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Produto do Catálogo
              </label>
              <select
                value={selectedProduct}
                onChange={(e) => {
                  setSelectedProduct(e.target.value);
                  const p = products.find(prod => prod.id === e.target.value);
                  if (p) {
                    setMessageText(`🔥 OFERTA IMPERDÍVEL!\n\n${p.title}\n💰 Apenas R$ ${p.price.toFixed(2)} no ${p.store}!\n\n👉 Aproveite o link oficial com cupom: ${p.url}\n\n#oferta #afiliado #${p.store.toLowerCase().replace(/\s+/g, '')}`);
                    setTextByNetwork({});
                  }
                }}
                className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-[#13e1d3]"
              >
                {products.map(p => (
                  <option key={p.id} value={p.id}>
                    [{p.store}] {p.title} — R$ {p.price.toFixed(2)}
                  </option>
                ))}
              </select>
            </div>

            {/* Media source */}
            <div className="pt-2 border-t border-slate-800">
              <label className="text-xs font-semibold text-slate-400 block mb-1.5">
                Origem da midia da publicacao
              </label>
              <div className="flex flex-wrap gap-2">
                {([
                  { id: 'photo', label: 'Upload de foto' },
                  { id: 'video', label: 'Upload de video' },
                  { id: 'product', label: 'Midia do produto' },
                ] as { id: MediaSource; label: string }[]).map((source) => (
                  <button
                    key={source.id}
                    type="button"
                    onClick={() => changeMediaSource(source.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer ${mediaSource === source.id ? 'bg-[#1768ff]/25 border-[#1768ff] text-white shadow-sm font-semibold' : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:text-slate-300'}`}
                  >
                    {source.label}
                  </button>
                ))}
              </div>
              {mediaSource !== 'product' && (
                <input
                  type="file"
                  accept={mediaSource === 'photo' ? 'image/*' : 'video/*'}
                  onChange={(event) => setUploadedMedia(event.target.files?.[0] || null)}
                  className="mt-2 w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-300"
                />
              )}
              {mediaSource === 'product' && (
                <p className="text-[11px] text-slate-500 mt-2">A Vizzion vai abrir o link do produto e buscar a imagem principal e os videos declarados na pagina.</p>
              )}
            </div>

            {/* Target Networks (Restored Facebook Feed & Facebook Marketplace!) */}
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1.5">
                Redes Sociais de Destino (Selecione onde publicar)
              </label>
              <div className="flex flex-wrap gap-2">
                {visibleNetworks.map(net => {
                  const active = selectedNetworks.includes(net.id);
                  return (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => toggleNetwork(net.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer flex items-center gap-1.5 ${
                        active
                          ? 'bg-[#1768ff]/25 border-[#1768ff] text-white shadow-sm font-semibold'
                          : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:text-slate-300'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${active ? 'bg-[#13e1d3]' : 'bg-slate-600'}`} />
                      {net.label}
                    </button>
                  );
                })}
              </div>
            </div>

          </div>

          {/* Composer Box (ALWAYS VISIBLE - NEVER HIDDEN!) */}
          <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#13e1d3] uppercase tracking-wider">
                  2. Texto / Legenda da Publicação
                </span>
                <span className="text-[10px] text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
                  Editável diretamente
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerateCopy}
                  disabled={isGenerating}
                  className="px-2.5 py-1 rounded-lg bg-[#1768ff]/25 hover:bg-[#1768ff]/40 border border-[#1768ff]/50 text-[#7cb2ff] text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                  title="Gerar copy com IA na Vizzion"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${isGenerating ? 'animate-pulse' : ''}`} />
                  <span>{isGenerating ? 'Gerando...' : 'Copy IA'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleInsertAffiliateLink}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1 cursor-pointer transition-colors"
                  title="Inserir link oficial do produto no final"
                >
                  <LinkIcon className="w-3.5 h-3.5 text-[#13e1d3]" />
                  <span>+ Link Afiliado</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyText}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copiado!' : 'Copiar Texto'}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="copy-network" className="text-[11px] text-slate-400">Copy para:</label>
              <select
                id="copy-network"
                value={copyNetwork}
                onChange={(event) => {
                  const network = event.target.value;
                  setCopyNetwork(network);
                  setMessageText(textByNetwork[network] || '');
                }}
                disabled={!selectedNetworks.length}
                className="bg-[#18222e] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white disabled:opacity-50"
              >
                {selectedNetworks.map((network) => (
                  <option key={network} value={network}>
                    {availableNetworks.find((item) => item.id === network)?.label || network}
                  </option>
                ))}
              </select>
              <span className="text-[10px] text-slate-500">A copy escolhida será usada apenas nessa rede.</span>
            </div>

            <textarea
              value={messageText}
              onChange={(e) => {
                const text = e.target.value;
                setMessageText(text);
                if (copyNetwork) setTextByNetwork((previous) => ({ ...previous, [copyNetwork]: text }));
              }}
              rows={8}
              placeholder="Digite aqui o texto da publicação que será postado nas redes sociais, ou utilize o botão acima para gerar automaticamente com a Vizzion IA..."
              className="w-full bg-[#18222e] border border-slate-700 rounded-xl p-3.5 text-xs text-slate-200 leading-relaxed font-sans focus:outline-none focus:border-[#13e1d3]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>Data:</span>
                <input
                  type="date"
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                />
                <span>Horário:</span>
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                />
              </div>

              <div className="flex items-center gap-2">
                {selectedNetworks.includes('facebook_marketplace') && (
                  <button
                    type="button"
                    onClick={handleOpenMarketplaceDirectly}
                    className="px-3 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-400 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Abre o Facebook Marketplace diretamente no navegador"
                  >
                    <Facebook className="w-3.5 h-3.5" />
                    <span>Abrir Marketplace</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handlePublishInTabs(false)}
                  disabled={isPublishing}
                  className="px-3 py-2 rounded-xl bg-[#142333] hover:bg-[#1a3148] border border-[#13e1d3]/40 text-[#13e1d3] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>{isPublishing ? 'Preparando...' : 'Preparar nas Abas'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePublishInTabs(true)}
                  disabled={isPublishing}
                  className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isPublishing ? 'Publicando...' : 'Publicar Agora'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSchedulePost}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-lg shadow-emerald-900/30"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Agendar na Fila
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Scheduled Post Queue */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#13e1d3]" />
              Fila de Publicações Agendadas
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 font-mono">
                {schedules.filter((post) => ['scheduled', 'processing'].includes(post.status)).length} na fila
              </span>
              <button
                type="button"
                onClick={() => void handleProcessQueue()}
                disabled={isProcessingQueue || !schedules.some((post) => ['scheduled', 'processing'].includes(post.status))}
                className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play className="w-3.5 h-3.5" />
                {isProcessingQueue ? 'Processando…' : 'Processar fila'}
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] divide-y divide-[#1f2b3a] overflow-hidden">
            {schedules.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Nenhuma publicação agendada na fila no momento.
              </div>
            ) : (
              schedules.map((post) => (
                <div key={post.id} className="p-4 space-y-2.5 hover:bg-[#17212e] transition-colors">
                  <div className="flex gap-3">
                    <div className="w-20 h-20 shrink-0 rounded-lg bg-black/40 border border-slate-700 overflow-hidden flex items-center justify-center">
                      {post.previewUrl || post.mediaUrl ? post.mediaType === 'video' ? (
                        <video
                          src={post.previewUrl || post.mediaUrl}
                          className="w-full h-full object-cover"
                          muted
                          preload="metadata"
                          onError={() => void refreshPreview(post)}
                        />
                      ) : (
                        <img
                          src={post.previewUrl || post.mediaUrl}
                          alt={post.mediaName || 'Mídia agendada'}
                          className="w-full h-full object-cover"
                          onError={() => void refreshPreview(post)}
                        />
                      ) : (
                        <div className="px-1 text-center text-[10px] text-slate-500">
                          <Image className="w-5 h-5 mx-auto mb-1" />
                          Mídia sem prévia
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-emerald-400 font-mono font-medium flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {post.runAt}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-300">
                            {Object.keys(post.textByNetwork || {}).length
                              ? `${Object.keys(post.textByNetwork || {}).length} copy(s) por rede`
                              : 'Copy compartilhada'}
                          </span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/15 text-blue-400 uppercase">
                            {post.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => { if (window.confirm('Excluir esta publicação da fila?')) onDeleteSchedule(post.id); }}
                            className="p-1 rounded bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                            title="Excluir da fila"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-300 line-clamp-3 font-sans whitespace-pre-line">
                        {post.text}
                      </p>
                    </div>
                  </div>
                  {post.status === 'failed' && post.hookTitle && (
                    <p className="text-xs text-rose-300 whitespace-pre-line">
                      Falha na fila: {post.hookTitle}
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400 border-t border-slate-800">
                    <div className="flex flex-wrap items-center gap-1">
                      {post.networks.map((n, i) => (
                        <span key={i} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                          {n === 'facebook_feed' ? 'FB Feed' : n === 'facebook_marketplace' ? 'FB Marketplace' : n}
                        </span>
                      ))}
                    </div>
                    <span className="text-emerald-400 font-medium">Link afiliado pronto</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
