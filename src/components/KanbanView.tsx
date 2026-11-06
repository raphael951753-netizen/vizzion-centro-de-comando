import React, { useState } from 'react';
import { 
  CheckSquare, 
  Plus, 
  MoreVertical, 
  Clock, 
  User, 
  AlertCircle, 
  CheckCircle2, 
  Filter, 
  Tag, 
  ArrowRight,
  ArrowLeft,
  X,
  Trash2
} from 'lucide-react';
import { Project, ProjectContact, Task, TaskStatus, TaskPriority } from '../types';

interface KanbanViewProps {
  tasks: Task[];
  projects: Project[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  onAddProject: (project: Project) => void;
  onDeleteProject: (projectId: string) => void;
  onUpdateProject: (project: Project) => void;
  onAddTask: (task: Task) => void;
  onDeleteTask: (taskId: string) => void;
  onUpdateTaskStatus: (taskId: string, newStatus: TaskStatus) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
}

const COLUMNS: { id: TaskStatus; title: string; color: string }[] = [
  { id: 'backlog', title: 'Backlog / Ideias', color: '#64748b' },
  { id: 'todo', title: 'A Fazer', color: '#1768ff' },
  { id: 'doing', title: 'Em Andamento', color: '#13e1d3' },
  { id: 'review', title: 'Revisão', color: '#ffb300' },
  { id: 'done', title: 'Concluído', color: '#10b981' }
];

export const KanbanView: React.FC<KanbanViewProps> = ({
  tasks,
  projects,
  selectedProjectId,
  onSelectProject,
  onAddProject,
  onDeleteProject,
  onUpdateProject,
  onAddTask,
  onDeleteTask,
  onUpdateTaskStatus,
  onToggleSubtask
}) => {
  const [filterAssignee, setFilterAssignee] = useState<string>('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium');
  const [newAssignee, setNewAssignee] = useState('Raphael Corsini');
  const [newDueDate, setNewDueDate] = useState('Hoje');
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectBio, setNewProjectBio] = useState('');
  const [newProjectDailyPosts, setNewProjectDailyPosts] = useState(2);
  const [contactNetwork, setContactNetwork] = useState<ProjectContact['network']>('whatsapp');
  const [contactLabel, setContactLabel] = useState('');
  const [contactValue, setContactValue] = useState('');

  const selectedProject = projects.find(project => project.id === selectedProjectId);
  const subprojects = projects.filter(project => project.parentId === 'proj-vizzion');
  const visibleProjectIds = [selectedProjectId];

  const filteredTasks = tasks.filter(t => {
    const matchesProject = visibleProjectIds.includes(t.projectId);
    return matchesProject && (filterAssignee === 'all' || t.assignee === filterAssignee);
  });

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const task: Task = {
      id: 'tsk-' + Date.now(),
      title: newTitle.trim(),
      status: 'todo',
      priority: newPriority,
      assignee: newAssignee,
      projectId: selectedProjectId,
      tags: ['Operação'],
      dueDate: newDueDate,
      createdAt: new Date().toISOString(),
      subtasks: []
    };

    onAddTask(task);
    setShowAddModal(false);
    setNewTitle('');
  };

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newProjectName.trim();
    if (!name) return;
    onAddProject({
      id: `proj-${Date.now()}`,
      name,
      parentId: 'proj-vizzion',
      bio: newProjectBio.trim(),
      logo: '',
      dailyPosts: Math.max(0, newProjectDailyPosts),
      tasksPerDay: 0,
      accounts: [],
      taskTemplates: [],
      contacts: [],
      aiPrompt: '',
      botConfig: {
        brand: name,
        persona: 'Assistente operacional do subprojeto.',
        greeting: `Olá! Sou o assistente do projeto ${name}.`,
        adminPhone: '',
        adminPin: ''
      }
    });
    setShowProjectModal(false);
    setNewProjectName('');
    setNewProjectBio('');
    setNewProjectDailyPosts(2);
  };

  const getNextStatus = (current: TaskStatus): TaskStatus | null => {
    const order: TaskStatus[] = ['backlog', 'todo', 'doing', 'review', 'done'];
    const idx = order.indexOf(current);
    return idx < order.length - 1 ? order[idx + 1] : null;
  };

  const getPrevStatus = (current: TaskStatus): TaskStatus | null => {
    const order: TaskStatus[] = ['backlog', 'todo', 'doing', 'review', 'done'];
    const idx = order.indexOf(current);
    return idx > 0 ? order[idx - 1] : null;
  };

  const generalContacts = projects.flatMap((project) => project.contacts || []);
  const visibleContacts = selectedProjectId === 'proj-vizzion' ? generalContacts : (selectedProject?.contacts || []);
  const addProjectContact = () => {
    if (selectedProjectId === 'proj-vizzion' || !contactLabel.trim() || !contactValue.trim() || !selectedProject) return;
    onUpdateProject({
      ...selectedProject,
      contacts: [...(selectedProject.contacts || []), { id: `contact-${Date.now()}`, network: contactNetwork, label: contactLabel.trim(), value: contactValue.trim() }]
    });
    setContactLabel('');
    setContactValue('');
  };

  const updateProjectPrompt = (aiPrompt: string) => {
    if (!selectedProject) return;
    onUpdateProject({ ...selectedProject, aiPrompt });
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <CheckSquare className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Quadro Kanban Operacional & Projetos</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Acompanhe o fluxo de publicações, rotinas de atendimento e esteira de vendas da equipe.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedProjectId}
            onChange={(e) => onSelectProject(e.target.value)}
            className="bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none"
          >
            {projects.map(project => (
              <option key={project.id} value={project.id}>
                {project.parentId ? `↳ ${project.name}` : project.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => setShowProjectModal(true)}
            className="px-4 py-2 rounded-xl bg-[#142333] border border-[#13e1d3]/40 text-[#13e1d3] font-semibold text-xs flex items-center gap-2 hover:bg-[#13e1d3]/10 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo Subprojeto
          </button>

          <select
            value={filterAssignee}
            onChange={(e) => setFilterAssignee(e.target.value)}
            className="bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none"
          >
            <option value="all">Todos os Responsáveis</option>
            {[...new Set(tasks.map((task) => task.assignee).filter(Boolean))].map((assignee) => (
              <option key={assignee} value={assignee}>{assignee}</option>
            ))}
          </select>

          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white font-semibold text-xs flex items-center gap-2 hover:opacity-95 transition-all cursor-pointer shadow-lg"
          >
            <Plus className="w-4 h-4" />
            Nova Tarefa
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-4 space-y-3">
        <button
          type="button"
          onClick={() => onSelectProject('proj-vizzion')}
          className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${selectedProjectId === 'proj-vizzion' ? 'bg-[#1768ff]/20 border-[#1768ff] text-white' : 'bg-[#18222e] border-slate-700 text-slate-300 hover:border-[#13e1d3]'}`}
        >
          <span className="text-xs font-bold block">Projeto Vizzion</span>
          <span className="text-[11px] text-slate-400">Projeto principal · tasks internas e subprojetos</span>
        </button>

        {selectedProjectId === 'proj-vizzion' && (
          <div className="pl-4 border-l border-[#1768ff]/50 space-y-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Subprojetos</div>
            {subprojects.length === 0 ? (
              <div className="text-xs text-slate-500">Nenhum subprojeto criado ainda.</div>
            ) : subprojects.map((project) => (
              <div key={project.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectProject(project.id)}
                  className="flex-1 text-left px-3 py-2 rounded-lg bg-[#18222e] border border-slate-700 hover:border-[#13e1d3] text-xs text-slate-200 cursor-pointer"
                >
                  ↳ {project.name}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Excluir o subprojeto ${project.name}? Os dados serao transferidos para o Projeto Vizzion.`)) onDeleteProject(project.id);
                  }}
                  className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                  title="Excluir subprojeto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-4 space-y-3">
          <div>
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">Prompt da IA do projeto</h3>
            <p className="text-[11px] text-slate-500 mt-1">Define como a IA deve tratar clientes neste projeto.</p>
          </div>
          <textarea
            value={selectedProject?.aiPrompt || ''}
            onChange={(event) => updateProjectPrompt(event.target.value)}
            placeholder="Ex: responda com tom consultivo, ofereça kits e envie um produto por mensagem..."
            rows={4}
            className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white resize-none"
          />
        </div>

        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-4 space-y-3">
          <div>
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">Contatos WhatsApp e Telegram</h3>
            <p className="text-[11px] text-slate-500 mt-1">No Projeto Vizzion, esta lista consolida os contatos dos subprojetos.</p>
          </div>
          {selectedProjectId !== 'proj-vizzion' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select value={contactNetwork} onChange={(event) => setContactNetwork(event.target.value as ProjectContact['network'])} className="bg-[#18222e] border border-slate-700 rounded-lg px-2 py-2 text-xs text-white">
                <option value="whatsapp">WhatsApp</option>
                <option value="telegram">Telegram</option>
              </select>
              <input value={contactLabel} onChange={(event) => setContactLabel(event.target.value)} placeholder="Nome do grupo" className="bg-[#18222e] border border-slate-700 rounded-lg px-2 py-2 text-xs text-white" />
              <div className="flex gap-2">
                <input value={contactValue} onChange={(event) => setContactValue(event.target.value)} placeholder="Link ou número" className="min-w-0 flex-1 bg-[#18222e] border border-slate-700 rounded-lg px-2 py-2 text-xs text-white" />
                <button type="button" onClick={addProjectContact} className="px-2 rounded-lg bg-[#1768ff] text-white text-xs cursor-pointer">+</button>
              </div>
            </div>
          )}
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {visibleContacts.length === 0 ? <span className="text-xs text-slate-500">Nenhum contato cadastrado.</span> : visibleContacts.map((contact) => (
              <div key={`${contact.id}-${contact.value}`} className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#18222e] text-xs">
                <span className="text-slate-200">{contact.label}</span>
                <span className="text-slate-500 truncate">{contact.network}: {contact.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Kanban Board Columns Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4 items-start">
        {COLUMNS.map((col) => {
          const colTasks = filteredTasks.filter(t => t.status === col.id);

          return (
            <div
              key={col.id}
              className="rounded-2xl bg-[#101720] border border-[#1e2c3d] p-3.5 space-y-3 min-h-[500px] flex flex-col"
            >
              {/* Column Header */}
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                  <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                    {col.title}
                  </span>
                </div>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-semibold">
                  {colTasks.length}
                </span>
              </div>

              {/* Task Cards Container */}
              <div className="space-y-3 flex-1">
                {colTasks.map((task) => {
                  const next = getNextStatus(task.status);
                  const prev = getPrevStatus(task.status);

                  return (
                    <div
                      key={task.id}
                      className="rounded-xl bg-[#17222f] border border-[#233549] p-3.5 space-y-2.5 hover:border-slate-600 transition-all shadow-md group"
                    >
                      {/* Priority Tag */}
                      <div className="flex items-center justify-between text-[10px]">
                        <span
                          className={`font-bold uppercase px-2 py-0.5 rounded ${
                            task.priority === 'urgent'
                              ? 'bg-rose-500/20 text-rose-400'
                              : task.priority === 'high'
                              ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-blue-500/20 text-blue-400'
                          }`}
                        >
                          {task.priority}
                        </span>
                        {task.dueDate && (
                          <span className="text-slate-400 font-mono">
                            ⏰ {task.dueDate}
                          </span>
                        )}
                      </div>

                      <h4 className="text-xs font-semibold text-slate-100 leading-snug">
                        {task.title}
                      </h4>

                      {/* Subtasks Checklist */}
                      {task.subtasks.length > 0 && (
                        <div className="space-y-1 pt-1.5 border-t border-slate-700/60">
                          {task.subtasks.map((st) => (
                            <label
                              key={st.id}
                              className="flex items-center gap-2 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={st.done}
                                onChange={() => onToggleSubtask(task.id, st.id)}
                                className="w-3.5 h-3.5 rounded bg-slate-900 border-slate-700 text-[#13e1d3] focus:ring-0"
                              />
                              <span className={st.done ? 'line-through text-slate-500' : ''}>
                                {st.text}
                              </span>
                            </label>
                          ))}
                        </div>
                      )}

                      {/* Card Footer: Assignee & Move Buttons */}
                      <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-[11px] text-slate-400">
                        <span className="truncate max-w-[100px]">{task.assignee}</span>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Excluir a task \"${task.title}\"?`)) onDeleteTask(task.id);
                            }}
                            className="w-5 h-5 rounded bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center cursor-pointer"
                            title="Excluir task"
                          >
                            <X className="w-3 h-3" />
                          </button>
                          {prev && (
                            <button
                              onClick={() => onUpdateTaskStatus(task.id, prev)}
                              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                              title="Voltar etapa"
                            >
                              <ArrowLeft className="w-3 h-3" />
                            </button>
                          )}
                          {next && (
                            <button
                              onClick={() => onUpdateTaskStatus(task.id, next)}
                              className="p-1 rounded bg-[#1768ff] hover:bg-[#13e1d3] text-white"
                              title="Avançar etapa"
                            >
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Project Modal */}
      {showProjectModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121922] border border-[#25364b] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">Criar Novo Subprojeto</h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  Dentro de: {selectedProject?.name || 'Projeto Vizzion'}
                </p>
              </div>
              <button onClick={() => setShowProjectModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProject} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Nome do Subprojeto</label>
                <input
                  type="text"
                  required
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="Ex: Operação Casa e Decoração"
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Descrição</label>
                <textarea
                  value={newProjectBio}
                  onChange={(e) => setNewProjectBio(e.target.value)}
                  placeholder="Qual será o objetivo deste subprojeto?"
                  rows={3}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white resize-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Postagens fixas por dia</label>
                <input
                  type="number"
                  min="0"
                  value={newProjectDailyPosts}
                  onChange={(e) => setNewProjectDailyPosts(Number(e.target.value) || 0)}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowProjectModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white font-bold text-xs"
                >
                  Criar Subprojeto
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Task Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121922] border border-[#25364b] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Criar Nova Tarefa Operacional</h3>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Título da Tarefa</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ex: Disparar promoções da Shopee no Telegram..."
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Prioridade</label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                    className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value="low">Baixa</option>
                    <option value="medium">Média</option>
                    <option value="high">Alta</option>
                    <option value="urgent">Urgente</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Prazo / Horário</label>
                  <input
                    type="text"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    placeholder="Ex: Hoje 16h"
                    className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Responsável</label>
                <input
                  type="text"
                  value={newAssignee}
                  onChange={(e) => setNewAssignee(e.target.value)}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white font-bold text-xs"
                >
                  Criar Tarefa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
