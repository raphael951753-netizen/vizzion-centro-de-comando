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
  currentUserRole: Member['role'];
  onDeleteMember: (memberId: string) => void;
}

export const EquipeView: React.FC<EquipeViewProps> = ({
  members,
  onAddMember,
  currentUserRole,
  onDeleteMember
}) => {
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'Master Admin' | 'Operador' | 'Afiliado'>('Operador');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email) return;

    onAddMember({
      id: 'usr-' + Date.now(),
      name,
      email,
      role,
      active: true
    });

    setShowModal(false);
    setName('');
    setEmail('');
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

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#13e1d3] text-black font-bold text-xs"
                >
                  Criar Conta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
