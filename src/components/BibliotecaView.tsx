import React, { useState } from 'react';
import { 
  Layers, 
  Image, 
  Video, 
  FileText, 
  Plus, 
  Search, 
  Download, 
  Copy, 
  Check, 
  Sparkles,
  ExternalLink
  , Trash2,
  X
} from 'lucide-react';
import { MediaAsset, PostSchedule } from '../types';

interface BibliotecaViewProps {
  media: MediaAsset[];
  onAddMedia: (asset: MediaAsset) => void;
  onDeleteMedia: (id: string) => void;
  schedules: PostSchedule[];
  onCompleteSchedule: (schedule: PostSchedule) => void;
  onDeleteSchedule: (postId: string) => void;
  onRefreshScheduleMedia: (postId: string) => Promise<string>;
}

export const BibliotecaView: React.FC<BibliotecaViewProps> = ({
  media,
  onAddMedia,
  onDeleteMedia,
  schedules,
  onCompleteSchedule,
  onDeleteSchedule,
  onRefreshScheduleMedia,
}) => {
  const [filterType, setFilterType] = useState<string>('all');
  const [section, setSection] = useState<'published' | 'queue'>('published');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewRetries, setPreviewRetries] = useState<Record<string, boolean>>({});
  const [unavailablePreviews, setUnavailablePreviews] = useState<Record<string, boolean>>({});

  const filteredMedia = media.filter(m => {
    return filterType === 'all' || m.type === filterType;
  });

  const handleCopy = (item: MediaAsset) => {
    navigator.clipboard.writeText(item.url || item.name);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const refreshPreview = async (scheduleId: string) => {
    if (previewRetries[scheduleId]) {
      setUnavailablePreviews((previous) => ({ ...previous, [scheduleId]: true }));
      return;
    }
    setPreviewRetries((previous) => ({ ...previous, [scheduleId]: true }));
    try {
      await onRefreshScheduleMedia(scheduleId);
      setUnavailablePreviews((previous) => ({ ...previous, [scheduleId]: false }));
    } catch (error) {
      setUnavailablePreviews((previous) => ({ ...previous, [scheduleId]: true }));
      console.error(`[Vizzion] Não foi possível atualizar a miniatura do agendamento ${scheduleId}:`, error);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Biblioteca de Mídias & Criativos</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Repositório central de fotos em alta resolução, vídeos virais e templates de copywriting validados.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setSection('queue')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${section === 'queue' ? 'bg-[#1768ff] border-[#1768ff] text-white' : 'bg-[#18222e] border-slate-700 text-slate-400 hover:text-white'}`}
          >
            Fila ({schedules.filter((post) => post.status === 'scheduled').length})
          </button>
          <button
            onClick={() => setSection('published')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${section === 'published' ? 'bg-[#1768ff] border-[#1768ff] text-white' : 'bg-[#18222e] border-slate-700 text-slate-400 hover:text-white'}`}
          >
            Publicados
          </button>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-2">
          {[
            { id: 'all', label: 'Todos' },
            { id: 'video', label: 'Vídeos' },
            { id: 'image', label: 'Imagens' },
            { id: 'copy_template', label: 'Templates' }
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setFilterType(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                filterType === t.id
                  ? 'bg-[#1768ff] border-[#1768ff] text-white'
                  : 'bg-[#18222e] border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {section === 'queue' ? (
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] divide-y divide-[#1f2b3a] overflow-hidden">
          {schedules.filter((post) => post.status === 'scheduled').length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">Nenhuma publicacao aguardando na fila.</div>
          ) : schedules.filter((post) => post.status === 'scheduled').map((post) => (
            <div key={post.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-20 h-20 shrink-0 rounded-lg bg-black/40 border border-slate-700 overflow-hidden flex items-center justify-center">
                  {!unavailablePreviews[post.id] && (post.previewUrl || post.mediaUrl) ? post.mediaType === 'video' ? (
                    <video
                      src={post.previewUrl || post.mediaUrl}
                      className="w-full h-full object-cover"
                      muted
                      preload="metadata"
                      onError={() => void refreshPreview(post.id)}
                    />
                  ) : (
                    <img
                      src={post.previewUrl || post.mediaUrl}
                      alt={post.mediaName || 'Mídia agendada'}
                      className="w-full h-full object-cover"
                      onError={() => void refreshPreview(post.id)}
                    />
                  ) : (
                    <div className="px-1 text-center text-[10px] text-slate-500">
                      {post.mediaType === 'video' ? <Video className="w-5 h-5 mx-auto mb-1" /> : <Image className="w-5 h-5 mx-auto mb-1" />}
                      Mídia sem prévia
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-emerald-400 font-semibold">{post.runAt}</div>
                  <div className="text-sm text-white font-semibold mt-1 line-clamp-2">{post.text.slice(0, 100)}</div>
                  <div className="text-[11px] text-slate-400 mt-1">Redes: {post.networks.join(', ')}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                type="button"
                onClick={() => { if (window.confirm('Excluir esta publicação da fila?')) onDeleteSchedule(post.id); }}
                className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                title="Excluir da fila"
                >
                <X className="w-3.5 h-3.5" />
                </button>
                <button
                type="button"
                onClick={() => onCompleteSchedule(post)}
                className="px-3 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold cursor-pointer"
              >
                Marcar como publicada
              </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredMedia.map((item) => (
          <div
            key={item.id}
            className="rounded-2xl bg-[#121922] border border-[#1f2b3a] overflow-hidden flex flex-col justify-between hover:border-slate-600 transition-all shadow-md group"
          >
            {/* Media Preview or Icon Header */}
            {item.url && !(item.scheduleId && unavailablePreviews[item.scheduleId]) ? (
              <div className="relative h-44 bg-black overflow-hidden">
                {item.type === 'video' ? (
                  <video
                    src={item.url}
                    className="w-full h-full object-cover"
                    controls
                    preload="metadata"
                    onError={() => { if (item.scheduleId) void refreshPreview(item.scheduleId); }}
                  />
                ) : (
                  <img
                    src={item.url}
                    alt={item.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    onError={() => { if (item.scheduleId) void refreshPreview(item.scheduleId); }}
                  />
                )}
                <div className="absolute top-3 left-3 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-black/70 text-white backdrop-blur-md">
                  {item.type}
                </div>
              </div>
            ) : (
              <div className="h-32 bg-gradient-to-tr from-[#141e2b] to-[#1c2b3d] flex flex-col items-center justify-center p-4 text-center">
                {item.type === 'video' ? <Video className="w-8 h-8 text-[#13e1d3] mb-2" /> : item.type === 'image' ? <Image className="w-8 h-8 text-[#13e1d3] mb-2" /> : <FileText className="w-8 h-8 text-[#13e1d3] mb-2" />}
                <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                  {item.scheduleId && unavailablePreviews[item.scheduleId] ? 'Prévia indisponível' : item.type === 'copy_template' ? 'Template de Copy' : 'Mídia sem prévia'}
                </span>
              </div>
            )}

            <div className="p-4 space-y-3">
              <div>
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                  {item.category} • {item.date}
                </span>
                <h3 className="text-xs font-semibold text-slate-100 line-clamp-2 mt-0.5">
                  {item.name}
                </h3>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs">
                <button
                  onClick={() => handleCopy(item)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedId === item.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === item.id ? 'Copiado!' : 'Copiar'}</span>
                </button>

                <span className="text-[11px] text-emerald-400 font-medium">Pronto para uso</span>
                <button type="button" onClick={() => onDeleteMedia(item.id)} className="p-1.5 rounded-lg text-rose-300 hover:bg-rose-500/15 cursor-pointer" title="Excluir da biblioteca"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          </div>
        ))}
      </div>
      )}
    </div>
  );
};
