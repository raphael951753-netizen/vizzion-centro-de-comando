export type Marketplace = 'Mercado Livre' | 'Shopee' | 'Amazon' | 'Magalu';

export interface ShopeeOfferV2 {
  itemId?: string | number | null;
  shopId?: string | number | null;
  productName?: string | null;
  price?: string | number | null;
  priceMin?: string | number | null;
  priceMax?: string | number | null;
  priceDiscountRate?: string | number | null;
  imageUrl?: string | null;
  productCatIds?: Array<string | number> | null;
  productLink?: string | null;
  offerLink?: string | null;
  shopName?: string | null;
  sales?: string | number | null;
  ratingStar?: string | number | null;
  commissionRate?: string | number | null;
  appExistRate?: string | number | null;
  appNewRate?: string | number | null;
  webExistRate?: string | number | null;
  webNewRate?: string | number | null;
  periodStartTime?: string | number | null;
  periodEndTime?: string | number | null;
  shopType?: Array<string | number> | null;
  sellerCommissionRate?: string | number | null;
  shopeeCommissionRate?: string | number | null;
  commission?: string | number | null;
}

export interface Product {
  id: string;
  title: string;
  price: number;
  oldPrice?: number;
  url: string;
  productUrl?: string;
  image?: string;
  category: string;
  store: Marketplace | string;
  sales: number;
  rating: number;
  projectId?: string;
  affiliateTag?: string;
  couponIds?: string[];
  couponNames?: string[];
  catalogSources?: string[];
  affiliateLinkMode?: 'provided' | 'generated';
  shopeeCategoryIds?: string[];
  shopeeOffer?: ShopeeOfferV2;
  inStock?: boolean;
}

export type TaskStatus = 'backlog' | 'todo' | 'doing' | 'review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface Subtask {
  id: string;
  text: string;
  done: boolean;
}

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee: string;
  projectId: string;
  subtasks: Subtask[];
  tags: string[];
  dueDate?: string;
  createdAt: string;
}

export interface SocialAccount {
  id: string;
  type: 'whatsapp' | 'telegram' | 'instagram' | 'tiktok' | 'facebook';
  label: string;
  items: string; // group names or target list separated by newline
}

export interface Project {
  id: string;
  name: string;
  parentId?: string | null;
  bio: string;
  logo?: string;
  dailyPosts: number;
  tasksPerDay: number;
  accounts: SocialAccount[];
  taskTemplates?: string[];
  contacts?: ProjectContact[];
  aiPrompt?: string;
  botConfig: {
    brand: string;
    persona: string;
    greeting: string;
    adminPhone: string;
    adminPin: string;
  };
}

export interface ProjectContact {
  id: string;
  network: 'whatsapp' | 'telegram' | 'instagram' | 'facebook' | 'tiktok';
  label: string;
  value: string;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  role: 'user' | 'assistant' | 'admin_whatsapp' | 'client';
  senderName: string;
  text: string;
  timestamp: string;
  threadId?: string;
  media?: {
    name: string;
    url: string;
    type: 'image' | 'video' | 'sheet' | 'file';
  }[];
  attachmentStatus?: 'loading' | 'ready' | 'error';
  attachmentStatusMessage?: string;
  toolExecution?: {
    toolName: string;
    status: 'success' | 'running' | 'error';
    summary: string;
  };
}

export interface PostSchedule {
  id: string;
  projectId: string;
  networks: ('instagram' | 'tiktok' | 'youtube' | 'facebook' | 'facebook_feed' | 'facebook_marketplace' | 'whatsapp')[];
  text: string;
  textByNetwork?: Record<string, string>;
  mediaType: 'image' | 'video';
  mediaUrl?: string;
  previewUrl?: string;
  mediaPath?: string;
  mediaMimeType?: string;
  mediaName?: string;
  mediaFile?: File;
  runAt: string;
  scheduledFor?: string;
  createdAt?: string;
  status: 'scheduled' | 'processing' | 'published' | 'failed';
  networkStatus?: Record<string, 'pending' | 'processing' | 'processed' | 'failed'>;
  hookTitle?: string;
}

export interface MediaAsset {
  id: string;
  name: string;
  type: 'image' | 'video' | 'copy_template';
  url: string;
  category: string;
  date: string;
  source?: 'upload' | 'product' | 'scheduled' | 'manual';
  networks?: string[];
  status?: 'published' | 'scheduled' | 'failed';
  text?: string;
  scheduleId?: string;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: 'Master Admin' | 'Operador' | 'Afiliado';
  active: boolean;
  officialPhone?: string;
}

export interface ActivityLog {
  id: string;
  action: string;
  details: string;
  timestamp: string;
  user: string;
}

// --------------------------------------------------------------------------
// Formato de saída do coletor antigo (CSV com 12 colunas, ponto-e-vírgula)
// Permite importar planilhas geradas pelo Coletor + Conversor Meli antigo
// diretamente no catálogo do Vizzion.
// --------------------------------------------------------------------------
export interface MeliCsvRow {
  marketplace: string;
  cupom: string;
  id: string;
  nome: string;
  preco: string;
  preco_anterior: string;
  preco_com_desconto: string;
  categoria: string;
  imagem_url: string;
  url: string;
  link_afiliado: string;
  status_conversao: string;
}

export function meliCsvRowToProduct(row: MeliCsvRow, projectId?: string): Product {
  const parseMoney = (s: string): number => {
    const n = Number(String(s || '').replace('R$', '').replace('.', '').replace(',', '.').trim());
    return isNaN(n) ? 0 : n;
  };
  return {
    id: row.id || '',
    title: row.nome || '',
    price: parseMoney(row.preco),
    oldPrice: parseMoney(row.preco_anterior) || undefined,
    url: row.url || row.link_afiliado || '',
    productUrl: row.url || '',
    image: row.imagem_url || '',
    category: row.categoria || 'Não identificada',
    store: row.marketplace || 'Mercado Livre',
    sales: 0,
    rating: 0,
    projectId,
    affiliateTag: row.link_afiliado || '',
    inStock: row.status_conversao !== 'Erro real' && row.status_conversao !== 'Não elegível',
  };
}
