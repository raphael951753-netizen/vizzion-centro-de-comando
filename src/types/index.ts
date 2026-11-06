export type Marketplace = 'Mercado Livre' | 'Shopee' | 'Amazon' | 'Magalu';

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
  network: 'whatsapp' | 'telegram';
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
  media?: {
    name: string;
    url: string;
    type: 'image' | 'video' | 'sheet' | 'file';
  }[];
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
  mediaType: 'image' | 'video';
  mediaUrl?: string;
  runAt: string;
  status: 'scheduled' | 'published' | 'failed';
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
}

export interface ActivityLog {
  id: string;
  action: string;
  details: string;
  timestamp: string;
  user: string;
}
