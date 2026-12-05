import React, { useState } from 'react';
import { 
  Users, 
  ShieldCheck, 
  Plus, 
  Mail, 
  UserCheck, 
  UserX, 
  Key, 
  ShieldAlert,
  Sparkles,
  Trash2
} from 'lucide-react';
import { Member } from '../types';

interface EquipeViewProps {
  members: Member[];
  onAddMember: (member: Member) => void;
  onCreateMember?: (input: { name: string; email: string; password: string; role: Member['role']; officialPhone?: string }) => Promise<void>;
  onLinkOfficialPhone?: (id: string, phone: string | null) => Promise<void>;
  currentUserRole: Member['role'];
  onDeleteMember: (memberId: string) => void;
}

export const EquipeView: React.FC<EquipeViewProps> = ({
  members,
  onAddMember,
  onCreateMember,
  onLinkOfficialPhone,
  currentUserRole,
  onDeleteMember
}) => {
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [officialPhone, setOfficialPhone] = useState('');
  const [role, setRole] = useState<'Master Admin' | 'Operador' | 'Afiliado'>('Operador');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [editingPhoneId, setEditingPhoneId] = useState<string | null>(null);
  const [editingPhone, setEditingPhone] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    if (!name || !email) return;
    const digits = officialPhone.replace(/\D/g, '');
    if (digits && (digits.length < 10 || digits.length > 15)) { setMsg('Número oficial inválido. Use DDI+DDD+número.'); return; }
    if (onCreateMember) {
      if (password.length < 8) { setMsg('Defina uma senha inicial com pelo menos 8 caracteres.'); return; }
      setSaving(true);
      try {
        await onCreateMember({ name, email, password, role, officialPhone: digits || undefined });
        setShowModal(false); setName(''); setEmail(''); setPassword(''); setOfficialPhone(''); setRole('Operador');
      } catch (err: any) { setMsg(err?.message || 'Não foi possível criar a conta.'); }
      finally { setSaving(false); }
      return;
    }
    onAddMember({ id: 'usr-' + Date.now(), name, email, role, active: true, officialPhone: digits || undefined });
    setShowModal(false); setName(''); setEmail(''); setOfficialPhone('');
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Equipe & Gestão de Integrantes</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Controle de acessos, papéis de operação e sincronização com contas Supabase Auth.
          </p>
        </div>

        <button
          onClick={() => setShowModal(true)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white font-semibold text-xs flex items-center gap-2 hover:opacity-95 transition-all cursor-pointer shadow-lg"
        >
          <Plus className="w-4 h-4" />
          Convidar Integrante
        </button>
      </div>

      {/* Members Table */}
      <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] overflow-hidden shadow-xl">
        <div className="p-4 border-b border-[#1f2b3a] flex items-center justify-between">
          <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
            Integrantes Cadastrados ({members.length})
          </span>
          <span className="text-xs text-emerald-400 font-medium">
            Todos com login ativo
          </span>
        </div>

        <div className="divide-y divide-[#1f2b3a]">
          {members.map((m) => (
            <div key={m.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#17212e] transition-colors">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-slate-200 text-sm">
                  {m.name.charAt(0)}
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-white">{m.name}</h4>
                  <span className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                    <Mail className="w-3 h-3 text-slate-500" />
                    {m.email}
                  </span>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {editingPhoneId === m.id ? (
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <input value={editingPhone} onChange={(e) => setEditingPhone(e.target.value.replace(/[^\d+]/g, ''))} placeholder="5524999820692" className="bg-[#18222e] border border-slate-700 rounded px-2 py-0.5 text-[11px] text-white w-36" />
                        <button type="button" onClick={async () => { const d = editingPhone.replace(/\D/g, ''); try { await onLinkOfficialPhone?.(m.id, d || null); setEditingPhoneId(null); setMsg(d ? 'Número oficial vinculado.' : 'Número oficial removido.'); } catch (e: any) { setMsg(e?.message || 'Falha ao vincular.'); } }} className="text-emerald-400 hover:text-emerald-300 cursor-pointer">Salvar</button>
                        <button type="button" onClick={() => setEditingPhoneId(null)} className="text-slate-500 cursor-pointer">Cancelar</button>
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <span className={m.officialPhone ? 'text-emerald-400/90' : ''}>{m.officialPhone ? `WhatsApp oficial: +${m.officialPhone}` : 'Sem número oficial'}</span>
                        {onLinkOfficialPhone && (currentUserRole === 'Master Admin' || currentUserRole === 'Operador') && (
                          <button type="button" onClick={() => { setEditingPhoneId(m.id); setEditingPhone(m.officialPhone || ''); }} className="text-slate-400 hover:text-white cursor-pointer underline decoration-dotted">{m.officialPhone ? 'alterar' : 'vincular'}</button>
                        )}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                    m.role === 'Master Admin'
                      ? 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                      : m.role === 'Operador'
                      ? 'bg-[#1768ff]/15 border-[#1768ff]/40 text-[#1768ff]'
                      : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  }`}
                >
                  {m.role}
                </span>

                <span className="flex items-center gap-1 text-xs text-emerald-400">
                  <UserCheck className="w-3.5 h-3.5" />
                  Ativo
                </span>
                {currentUserRole === 'Master Admin' && m.role !== 'Master Admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Excluir o integrante ${m.name}?`)) onDeleteMember(m.id);
                    }}
                    className="px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-rose-500/20"
                    title="Somente o Master Admin pode excluir integrantes"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Modal Add Member */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121922] border border-[#25364b] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-white">Adicionar Novo Integrante</h3>

            <form onSubmit={handleAdd} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Nome Completo</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Carlos Eduardo..."
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">E-mail Corporativo</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="carlos@vizzion.com"
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              {onCreateMember && (
                <>
                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1">Senha inicial (mín. 8 caracteres)</label>
                    <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Defina a senha inicial" className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1">Número oficial WhatsApp (DDI, fixo da conta)</label>
                    <input type="text" inputMode="numeric" value={officialPhone} onChange={(e) => setOfficialPhone(e.target.value.replace(/[^\d+]/g, ''))} placeholder="5524999820692" className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" />
                    <p className="text-[10px] text-slate-500 mt-1">Usado para reconhecer admin/operação remota pelo contato (`Vizzion connect as admin`).</p>
                  </div>
                </>
              )}

              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Papel / Nível de Acesso</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="Operador">Operador (Atendimento e Publicação)</option>
                  <option value="Afiliado">Afiliado (Visualização e Disparo)</option>
                  <option value="Master Admin">Master Admin (Controle Total)</option>
                </select>
              </div>

              {msg && <div className="text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">{msg}</div>}
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => { setShowModal(false); setMsg(''); }}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#13e1d3] text-black font-bold text-xs disabled:opacity-60"
                >
                  {saving ? 'Criando...' : 'Criar Conta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
