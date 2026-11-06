import { Product, Task, Project, Member, MediaAsset, ChatMessage } from '../types';

export const INITIAL_PRODUCTS: Product[] = [
  {
    id: 'MLB-101',
    title: 'Cadeira Gamer Ergonômica Reclinável 180° com Apoio Lombar',
    price: 799.90,
    oldPrice: 1199.00,
    url: 'https://mercadolivre.com.br/exemplo-cadeira-gamer?aff_sub=vizzion',
    image: 'https://images.unsplash.com/photo-1598550476439-6847785fcea6?w=600&auto=format&fit=crop&q=80',
    category: 'Móveis & Escritório',
    store: 'Mercado Livre',
    sales: 1420,
    rating: 4.8,
    projectId: 'proj-meli',
    affiliateTag: 'vizzion-ml-20'
  },
  {
    id: 'SHP-202',
    title: 'Fone de Ouvido Bluetooth Sem Fio com Cancelamento de Ruído ANC',
    price: 119.90,
    oldPrice: 229.00,
    url: 'https://shopee.com.br/fone-bluetooth-anc?aff_id=vizzion_shp',
    image: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600&auto=format&fit=crop&q=80',
    category: 'Áudio & Eletrônicos',
    store: 'Shopee',
    sales: 6850,
    rating: 4.9,
    projectId: 'proj-shopee',
    affiliateTag: 'vizzion-shp-10'
  },
  {
    id: 'AMZ-303',
    title: 'Echo Pop Smart Speaker com Alexa e Som Compacto',
    price: 249.00,
    oldPrice: 349.00,
    url: 'https://amazon.com.br/echo-pop?tag=vizzion-amz-20',
    image: 'https://images.unsplash.com/photo-1543512214-318c7553f230?w=600&auto=format&fit=crop&q=80',
    category: 'Casa Inteligente',
    store: 'Amazon',
    sales: 3200,
    rating: 4.7,
    projectId: 'proj-geral',
    affiliateTag: 'vizzion-amz-20'
  },
  {
    id: 'MGL-404',
    title: 'Fritadeira Elétrica Air Fryer 4L Digital Inox 1500W',
    price: 289.90,
    oldPrice: 429.00,
    url: 'https://magazineluiza.com.br/air-fryer-digital?parceiro=vizzion',
    image: 'https://images.unsplash.com/photo-1584269600464-37b1b58a9fe7?w=600&auto=format&fit=crop&q=80',
    category: 'Eletrodomésticos',
    store: 'Magalu',
    sales: 980,
    rating: 4.6,
    projectId: 'proj-geral',
    affiliateTag: 'vizzion-mgl-05'
  },
  {
    id: 'MLB-105',
    title: 'Suporte Articulado para 2 Monitores com Pistão a Gás 17 a 32',
    price: 219.00,
    oldPrice: 319.90,
    url: 'https://mercadolivre.com.br/suporte-articulado-duplo?aff_sub=vizzion',
    image: 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?w=600&auto=format&fit=crop&q=80',
    category: 'Setup & Escritório',
    store: 'Mercado Livre',
    sales: 840,
    rating: 4.9,
    projectId: 'proj-meli',
    affiliateTag: 'vizzion-ml-20'
  },
  {
    id: 'SHP-206',
    title: 'Teclado Mecânico Sem Fio RGB Hot-Swappable Switch Red',
    price: 189.90,
    oldPrice: 320.00,
    url: 'https://shopee.com.br/teclado-mecanico-rgb?aff_id=vizzion_shp',
    image: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=600&auto=format&fit=crop&q=80',
    category: 'Games & Periféricos',
    store: 'Shopee',
    sales: 2450,
    rating: 4.8,
    projectId: 'proj-shopee',
    affiliateTag: 'vizzion-shp-10'
  }
];

export const INITIAL_PROJECTS: Project[] = [
  {
    id: 'proj-vizzion',
    name: 'Projeto Vizzion',
    parentId: null,
    bio: 'Projeto principal que organiza os subprojetos e as tasks diárias da operação.',
    logo: '',
    dailyPosts: 0,
    tasksPerDay: 0,
    accounts: [],
    taskTemplates: [],
    botConfig: {
      brand: 'Vizzion',
      persona: 'Assistente operacional do Centro de Comando.',
      greeting: 'Centro de Comando Vizzion conectado.',
      adminPhone: '',
      adminPin: ''
    }
  },
  {
    id: 'proj-meli',
    name: 'Mercado Livre Brasil',
    parentId: 'proj-vizzion',
    bio: 'Operação de ofertas e cupons oficiais do Mercado Livre.',
    logo: 'https://images.unsplash.com/photo-1579208575657-c595a05383b7?w=120&auto=format&fit=crop&q=80',
    dailyPosts: 3,
    tasksPerDay: 2,
    accounts: [
      { id: 'acc-1', type: 'whatsapp', label: 'Grupo VIP Meli Ofertas', items: 'Grupo VIP 01 - Eletrônicos\nGrupo VIP 02 - Casa & Decoração' },
      { id: 'acc-2', type: 'telegram', label: 'Canal Meli Achadinhos', items: '@achadinhos_meli_brasil' },
      { id: 'acc-3', type: 'instagram', label: '@achadinhos.meli', items: 'Feed + Stories' }
    ],
    botConfig: {
      brand: 'Achadinhos Meli',
      persona: 'Simpático, focado em custo-benefício e rapidez.',
      greeting: 'Olá! Sou o assistente de ofertas do Mercado Livre. O que você gostaria de encontrar hoje?',
      adminPhone: '+55 11 98765-4321',
      adminPin: '1234'
    }
  },
  {
    id: 'proj-shopee',
    name: 'Shopee Cupons & Achados',
    parentId: 'proj-vizzion',
    bio: 'Foco em produtos virais do TikTok e cupons de frete grátis.',
    logo: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=120&auto=format&fit=crop&q=80',
    dailyPosts: 4,
    tasksPerDay: 3,
    accounts: [
      { id: 'acc-4', type: 'whatsapp', label: 'Lista de Transmissão Shopee', items: 'Lista Clientes VIP Shopee' },
      { id: 'acc-5', type: 'tiktok', label: '@achadosdashopee', items: 'Vídeos Diários' }
    ],
    botConfig: {
      brand: 'Achadinhos Shopee',
      persona: 'Animado, emojis moderados, ganchos curtos e foco em descontos.',
      greeting: 'Opa, tudo bem? Tô aqui pra te achar os melhores cupons e achadinhos da Shopee!',
      adminPhone: '+55 11 98765-4321',
      adminPin: '1234'
    }
  },
  {
    id: 'proj-geral',
    parentId: 'proj-vizzion',
    name: 'Agência Multicanal (Geral)',
    bio: 'Coordenação estratégica da esteira de produtos e afiliados.',
    logo: '',
    dailyPosts: 2,
    tasksPerDay: 2,
    accounts: [],
    botConfig: {
      brand: 'Vizzion Comando',
      persona: 'Estrategista profissional de vendas e e-commerce.',
      greeting: 'Central de Operação Vizzion conectada.',
      adminPhone: '+55 11 98765-4321',
      adminPin: '1234'
    }
  }
];

export const INITIAL_TASKS: Task[] = [
  {
    id: 'tsk-1',
    title: 'Separar os 5 maiores descontos de eletrônicos do Mercado Livre',
    status: 'doing',
    priority: 'urgent',
    assignee: 'Raphael Corsini',
    projectId: 'proj-meli',
    tags: ['Promoção', 'Meli'],
    dueDate: 'Hoje',
    createdAt: new Date().toISOString(),
    subtasks: [
      { id: 'sub-1', text: 'Conferir preço original e desconto real', done: true },
      { id: 'sub-2', text: 'Gerar link de afiliado rastreado', done: true },
      { id: 'sub-3', text: 'Montar roteiro para Reels/TikTok', done: false }
    ]
  },
  {
    id: 'tsk-2',
    title: 'Disparar oferta da Cadeira Gamer nos grupos VIP do WhatsApp',
    status: 'todo',
    priority: 'high',
    assignee: 'Operador VIP',
    projectId: 'proj-meli',
    tags: ['WhatsApp', 'Disparo'],
    dueDate: 'Hoje 14:00',
    createdAt: new Date().toISOString(),
    subtasks: [
      { id: 'sub-4', text: 'Preparar foto em alta definição', done: true },
      { id: 'sub-5', text: 'Disparar na lista de transmissão', done: false }
    ]
  },
  {
    id: 'tsk-3',
    title: 'Importar nova planilha de cupons da Shopee de frete grátis',
    status: 'backlog',
    priority: 'medium',
    assignee: 'Raphael Corsini',
    projectId: 'proj-shopee',
    tags: ['Catálogo', 'CSV'],
    dueDate: 'Amanhã',
    createdAt: new Date().toISOString(),
    subtasks: []
  },
  {
    id: 'tsk-4',
    title: 'Revisar legendas e ganchos de vídeo do Fone Bluetooth ANC',
    status: 'review',
    priority: 'medium',
    assignee: 'Mariana Lima',
    projectId: 'proj-shopee',
    tags: ['Copywriting', 'Vídeo'],
    dueDate: 'Hoje 16:30',
    createdAt: new Date().toISOString(),
    subtasks: [
      { id: 'sub-6', text: 'Adicionar gancho de 3 segundos', done: true },
      { id: 'sub-7', text: 'Inserir chamada para o link na bio', done: true }
    ]
  },
  {
    id: 'tsk-5',
    title: 'Conferir relatórios de comissões da semana no painel Magalu',
    status: 'done',
    priority: 'low',
    assignee: 'Mariana Lima',
    projectId: 'proj-geral',
    tags: ['Financeiro', 'Comissões'],
    dueDate: 'Ontem',
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    subtasks: [
      { id: 'sub-8', text: 'Baixar relatório CSV de vendas faturadas', done: true }
    ]
  }
];

export const INITIAL_MEMBERS: Member[] = [
  { id: 'usr-1', name: 'Raphael Corsini', email: 'raphael@vizzion.com', role: 'Master Admin', active: true },
  { id: 'usr-2', name: 'Mariana Lima', email: 'mariana@vizzion.com', role: 'Operador', active: true },
  { id: 'usr-3', name: 'Lucas Silva', email: 'lucas@vizzion.com', role: 'Afiliado', active: true }
];

export const INITIAL_MEDIA: MediaAsset[] = [
  {
    id: 'med-1',
    name: 'Cadeira Gamer - Review Unboxing 15s',
    type: 'video',
    url: 'https://images.unsplash.com/photo-1598550476439-6847785fcea6?w=600&auto=format&fit=crop&q=80',
    category: 'Móveis',
    date: 'Hoje'
  },
  {
    id: 'med-2',
    name: 'Fone ANC - Teste Isolamento Acústico',
    type: 'video',
    url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600&auto=format&fit=crop&q=80',
    category: 'Áudio',
    date: 'Ontem'
  },
  {
    id: 'med-3',
    name: 'Template Gancho Urgência: "Nem o vendedor sabia desse cupom!"',
    type: 'copy_template',
    url: '',
    category: 'Copywriting',
    date: 'Esta semana'
  }
];

export const INITIAL_CHAT_MESSAGES: ChatMessage[] = [
  {
    id: 'msg-1',
    channelId: 'ia',
    role: 'assistant',
    senderName: 'Vizzion IA',
    text: 'Olá! Sou a Vizzion IA, seu cérebro e agente operacional do Centro de Comando. Posso auditar planilhas, criar tarefas, gerar copies com foto e vídeo para redes sociais, checar preços em tempo real com Google Search e automatizar o WhatsApp. Como posso te ajudar agora?',
    timestamp: '09:00'
  }
];
