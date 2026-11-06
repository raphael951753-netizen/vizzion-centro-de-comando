import React, { useState, useRef } from 'react';
import { resolveProductImage } from '../functions';
import { 
  ShoppingBag, 
  ExternalLink, 
  Copy, 
  Check, 
  Send, 
  Plus, 
  Filter, 
  Search, 
  Tag, 
  TrendingUp, 
  Sparkles, 
  CheckCircle2,
  AlertTriangle,
  X,
  FileSpreadsheet,
  Download,
  Upload,
  Layers,
  Facebook,
  DollarSign
} from 'lucide-react';
import { Product, Marketplace } from '../types';

interface OfertasViewProps {
  products: Product[];
  projectId: string;
  onAddProduct: (product: Product) => void;
  onBroadcastOffer: (product: Product) => void;
  onUpdateProductPrice?: (productId: string, newPrice: number, available?: boolean) => void;
  onBatchUpdateProducts?: (updatedProducts: Product[]) => void;
}

export const OfertasView: React.FC<OfertasViewProps> = ({
  products,
  projectId,
  onAddProduct,
  onBroadcastOffer,
  onUpdateProductPrice,
  onBatchUpdateProducts
}) => {
  const scopedProducts = projectId === 'proj-vizzion'
    ? products
    : products.filter((product) => product.projectId === projectId);
  // Selected Marketplace Vitrine
  const [activeVitrine, setActiveVitrine] = useState<string>('Mercado Livre');
  const [catalogSection, setCatalogSection] = useState<'vitrine' | 'spreadsheet'>('vitrine');
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterMinPrice, setFilterMinPrice] = useState('');
  const [filterMaxPrice, setFilterMaxPrice] = useState('');
  const [filterMinDiscount, setFilterMinDiscount] = useState(0);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 40;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Imagens resolvidas: baixa/raspa a URL da planilha e usa a imagem real no card.
  const [resolvedImages, setResolvedImages] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('vizzion_resolved_images') || '{}'); } catch { return {}; }
  });

  React.useEffect(() => {
    localStorage.setItem('vizzion_resolved_images', JSON.stringify(resolvedImages));
  }, [resolvedImages]);

  React.useEffect(() => {
    let cancelled = false;
    const queue = scopedProducts.filter((product) => product.image && !resolvedImages[product.id]).slice(0, 12);
    if (!queue.length) return;
    (async () => {
      for (const product of queue) {
        if (cancelled) return;
        const dataUrl = await resolveProductImage(product.image, product.productUrl || product.url, product.id);
        if (cancelled) return;
        if (dataUrl) {
          setResolvedImages((current) => ({ ...current, [product.id]: dataUrl }));
          break; // atualiza a tela com a primeira e continua no prÃ³ximo ciclo
        }
      }
    })();
    return () => { cancelled = true; };
  }, [scopedProducts]);

  // Modals
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);

  // Facebook Marketplace Modal
  const [facebookModalProduct, setFacebookModalProduct] = useState<Product | null>(null);
  const [marketplaceLocation, setMarketplaceLocation] = useState('SÃ£o Paulo - SP');
  const [marketplaceDelivery, setMarketplaceDelivery] = useState(true);
  const [marketplaceGroups, setMarketplaceGroups] = useState(3);
  const [copiedMarketplace, setCopiedMarketplace] = useState(false);

  // Manual Add Form State (as fallback)
  const [newTitle, setNewTitle] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newOldPrice, setNewOldPrice] = useState('');
  const [newStore, setNewStore] = useState<Marketplace>('Mercado Livre');
  const [newCategory, setNewCategory] = useState('EletrÃ´nicos');
  const [newUrl, setNewUrl] = useState('');
  const [newImage, setNewImage] = useState('');

  // CSV Import State
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsedCsvProducts, setParsedCsvProducts] = useState<Product[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');

  // Marketplaces list with branding colors
  const vitrines = [
    { id: 'all', label: 'Vitrine do Projeto', color: 'from-teal-500 to-emerald-600', badge: 'Projeto' }
  ];

  // Filter products by active vitrine, filters and search
  const discountOf = (p: Product) => (p.oldPrice && p.oldPrice > p.price ? Math.round(((p.oldPrice - p.price) / p.oldPrice) * 100) : 0);
  const filteredProducts = scopedProducts.filter(p => {
    const matchesSearch = p.title.toLowerCase().includes(search.toLowerCase()) ||
                          p.category.toLowerCase().includes(search.toLowerCase()) ||
                          p.store.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = filterCategory === 'all' || p.category.toLowerCase() === filterCategory.toLowerCase();
    const matchesMinPrice = !filterMinPrice || p.price >= Number(filterMinPrice);
    const matchesMaxPrice = !filterMaxPrice || p.price <= Number(filterMaxPrice);
    const matchesDiscount = !filterMinDiscount || discountOf(p) >= filterMinDiscount;
    return matchesSearch && matchesCategory && matchesMinPrice && matchesMaxPrice && matchesDiscount;
  });

  // PaginaÃ§Ã£o de 40 em 40 para nÃ£o pesar a vitrine
  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  React.useEffect(() => { setPage(1); }, [search, filterCategory, filterMinPrice, filterMaxPrice, filterMinDiscount, projectId]);
  const pagedProducts = filteredProducts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const categories = [...new Set(scopedProducts.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  // Calculate Vitrine metrics
  const vitrineProducts = scopedProducts;
  const totalVitrineValue = vitrineProducts.reduce((acc, p) => acc + p.price, 0);
  const avgVitrinePrice = vitrineProducts.length > 0 ? totalVitrineValue / vitrineProducts.length : 0;
  const estimatedVitrineCommission = totalVitrineValue * 0.12;

  // Copy link handler
  const handleCopyLink = (p: Product) => {
    navigator.clipboard.writeText(p.url);
    setCopiedId(p.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Google Search nÃ£o acessa as pÃ¡ginas de produto: a atualizaÃ§Ã£o de preÃ§os por busca
  // foi removida. As fontes de atualizaÃ§Ã£o sÃ£o o Garimpo (Shopee API / ExtensÃ£o ML).

  // CSV/TSV Parser function
  const parseSpreadsheetText = (text: string) => {
    const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length < 2) return [];

    // Detect delimiter (; or , or \t)
    const firstLine = lines[0];
    const delimiter = firstLine.includes(';') ? ';' : firstLine.includes('\t') ? '\t' : ',';
    const headers = firstLine.split(delimiter).map(h => h.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['"]/g, '').replace(/\s+/g, '_'));

    const parsed: Product[] = [];

    // Helper to find column index
    const findCol = (possibleNames: string[]) => {
      return headers.findIndex(h => possibleNames.some(p => h.includes(p)));
    };

    const idIdx = findCol(['id', 'codigo', 'sku']);
    const titleIdx = findCol(['titulo', 'title', 'nome', 'produto', 'name', 'descricao']);
    const priceIdx = findCol(['preco', 'price', 'valor', 'preco_atual']);
    const oldPriceIdx = findCol(['preco_antigo', 'preco_anterior', 'de', 'old_price', 'valor_antigo', 'preco_antigo_']);
    const productUrlIdx = findCol(['link_oficial', 'url_produto', 'pagina_produto', 'link_do_produto', 'link_produto']);
    const affiliateIdx = findCol(['link_afiliado', 'url_afiliado', 'afiliado']);
    const urlIdx = findCol(['link', 'url']);
    const imgIdx = findCol(['imagem', 'image', 'foto', 'img', 'url_da_imagem', 'imagem_url', 'imagem_do_produto']);
    const catIdx = findCol(['categoria', 'category', 'departamento', 'secao']);
    const storeIdx = findCol(['loja', 'store', 'marketplace']);
    const salesIdx = findCol(['vendas', 'sales', 'vendidos']);
    const ratingIdx = findCol(['nota', 'rating', 'avaliacao', 'estrelas']);
    // A coluna genÃ©rica 'link'/'url' pode ser o link oficial ou de afiliado:
    // se affiliateIdx nÃ£o existe mas urlIdx sim, usa a genÃ©rica como afiliado.
    const fallbackAffiliateIdx = affiliateIdx !== -1 ? affiliateIdx : urlIdx;
    const fallbackProductUrlIdx = productUrlIdx !== -1 ? productUrlIdx : (affiliateIdx === -1 ? urlIdx : -1);

    // Parse rows
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const cols = line.split(delimiter).map(c => c.trim().replace(/^["']|["']$/g, ''));

      const title = titleIdx !== -1 && cols[titleIdx] ? cols[titleIdx] : `Produto ${i}`;
      
      // Parse price (handles R$ 1.299,00 or 1299,00 or 1299.00)
      const parsePrice = (raw: string) => {
        if (!raw) return 0;
        let cleaned = raw.replace(/[^\d,.]/g, '');
        if (cleaned.includes(',') && cleaned.includes('.')) {
          cleaned = cleaned.replace(/\./g, '').replace(',', '.');
        } else if (cleaned.includes(',')) {
          cleaned = cleaned.replace(',', '.');
        }
        const val = parseFloat(cleaned);
        return isNaN(val) ? 0 : val;
      };

      const price = priceIdx !== -1 ? parsePrice(cols[priceIdx]) : 99.90;
      const oldPrice = oldPriceIdx !== -1 ? parsePrice(cols[oldPriceIdx]) : undefined;
      const storeVal = storeIdx !== -1 && cols[storeIdx] ? cols[storeIdx] : (activeVitrine === 'all' ? 'Mercado Livre' : activeVitrine);
      const category = catIdx !== -1 && cols[catIdx] ? cols[catIdx] : 'Geral';
      const productUrl = fallbackProductUrlIdx !== -1 && cols[fallbackProductUrlIdx] ? cols[fallbackProductUrlIdx] : '';
      const affiliateUrl = fallbackAffiliateIdx !== -1 && cols[fallbackAffiliateIdx] ? cols[fallbackAffiliateIdx] : productUrl;
      const image = imgIdx !== -1 && cols[imgIdx] ? cols[imgIdx] : '';
      const sales = salesIdx !== -1 ? parseInt(cols[salesIdx]) || 150 : 150;
      const rating = ratingIdx !== -1 ? parseFloat(cols[ratingIdx]) || 4.8 : 4.8;
      const id = idIdx !== -1 && cols[idIdx] ? cols[idIdx] : `prod-csv-${Date.now()}-${i}`;

      parsed.push({
        id,
        title,
        price,
        oldPrice: oldPrice && oldPrice > price ? oldPrice : undefined,
        url: affiliateUrl,
        productUrl,
        image,
        category,
        store: storeVal,
        sales,
        rating,
        inStock: true,
        projectId
      });
    }

    return parsed;
  };

  // Handle file input change
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        const productsList = parseSpreadsheetText(content);
        setParsedCsvProducts(productsList);
      }
    };
    reader.readAsText(file);
  };

  // Confirm Spreadsheet Import
  const handleConfirmImport = () => {
    if (parsedCsvProducts.length === 0) {
      alert('Nenhum produto vÃ¡lido encontrado na planilha.');
      return;
    }

    if (importMode === 'replace' && onBatchUpdateProducts) {
      if (confirm(`Substituir todos os produtos da vitrine pelo conteÃºdo da planilha (${parsedCsvProducts.length} itens)?`)) {
        if (activeVitrine === 'all') {
          onBatchUpdateProducts(parsedCsvProducts);
        } else {
          const otherProducts = scopedProducts.filter(p => p.store.toLowerCase() !== activeVitrine.toLowerCase());
          onBatchUpdateProducts([...otherProducts, ...parsedCsvProducts]);
        }
        setShowUploadModal(false);
        setParsedCsvProducts([]);
        alert(`${parsedCsvProducts.length} produtos importados com sucesso!`);
      }
    } else {
      parsedCsvProducts.forEach(p => onAddProduct(p));
      setShowUploadModal(false);
      setParsedCsvProducts([]);
      alert(`${parsedCsvProducts.length} produtos adicionados com sucesso Ã  vitrine!`);
    }
  };

  // Download Updated Spreadsheet CSV
  const handleDownloadCsv = () => {
    const itemsToExport = filteredProducts;
    if (itemsToExport.length === 0) {
      alert('NÃ£o hÃ¡ produtos para exportar nesta vitrine.');
      return;
    }

    const headers = ['id', 'titulo', 'preco', 'preco_antigo', 'link', 'imagem', 'categoria', 'loja', 'vendas', 'nota', 'disponibilidade'];
    const rows = itemsToExport.map(p => [
      p.id,
      `"${p.title.replace(/"/g, '""')}"`,
      p.price.toFixed(2).replace('.', ','),
      p.oldPrice ? p.oldPrice.toFixed(2).replace('.', ',') : '',
      `"${p.url}"`,
      `"${p.image || ''}"`,
      `"${p.category}"`,
      `"${p.store}"`,
      p.sales,
      p.rating,
      p.inStock === false ? 'ESGOTADO' : 'DISPONIVEL'
    ]);

    const csvContent = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `planilha-catalogo-${activeVitrine.toLowerCase().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Download Sample Template CSV
  const handleDownloadTemplate = () => {
    const template = `id;titulo;preco;preco_antigo;link;imagem;categoria;loja;vendas;nota\nMLB1;Cadeira Gamer ErgonÃ´mica ReclinÃ¡vel;799,90;1199,00;https://mercadolivre.com.br/afiliado;https://images.unsplash.com/photo-1598550476439-6847785fdd52;Cadeiras Gamer;Mercado Livre;1200;4.8\nSHP1;Fone Bluetooth Sem Fio TWS;129,90;199,90;https://shopee.com.br/afiliado;https://images.unsplash.com/photo-1590658268037-6bf12165a8df;Ãudio;Shopee;3400;4.9\nAMZ1;Smart TV 50 Polegadas 4K UHD;2199,00;2899,00;https://amazon.com.br/afiliado;https://images.unsplash.com/photo-1593359677879-a4bb92f829d1;Smart TVs;Amazon;850;4.7\n`;
    const blob = new Blob([template], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `modelo-planilha-vizzion.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Open Facebook Marketplace Dialog for Product
  const handleOpenFacebookMarketplaceModal = (product: Product) => {
    setFacebookModalProduct(product);
    setCopiedMarketplace(false);
  };

  // Generate Facebook Marketplace Compliant Text
  const getFacebookMarketplaceText = (product: Product) => {
    return `${product.title}\n\nCondiÃ§Ã£o: Novo na caixa / Lacrado\nPreÃ§o especial: R$ ${product.price.toFixed(2)}\nLocalizaÃ§Ã£o: ${marketplaceLocation}\n\nDescriÃ§Ã£o:\nProduto original de alta qualidade com nota fiscal e garantia. Envio rÃ¡pido para todo o Brasil ou retirada em mÃ£os.\n\nInteressados chamar no chat para combinar a entrega!`;
  };

  const handleCopyFacebookMarketplaceText = () => {
    if (!facebookModalProduct) return;
    navigator.clipboard.writeText(getFacebookMarketplaceText(facebookModalProduct));
    setCopiedMarketplace(true);
    setTimeout(() => setCopiedMarketplace(false), 2000);
  };

  const handleOpenFacebookMarketplace = () => {
    window.open('https://www.facebook.com/marketplace/create/item', '_blank');
  };

  return (
    <div className="space-y-6">
      {/* Top Header with Primary Actions */}
      <div className="p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Vitrines & CatÃ¡logos de Marketplaces</h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#13e1d3]/15 text-[#13e1d3] border border-[#13e1d3]/30">
              Vizzion IA
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Cada marketplace possui sua vitrine prÃ³pria e independente. Cadastre produtos via upload de planilhas e atualize preÃ§os com Google Search.
          </p>
        </div>

        {/* Action Buttons: Spreadsheet Upload + Google Search Audit */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setShowUploadModal(true)}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white font-bold text-xs flex items-center gap-2 hover:opacity-95 transition-all cursor-pointer shadow-lg shadow-[#1768ff]/25"
          >
            <Upload className="w-4 h-4" />
            <span>Upload de Planilha (CSV)</span>
          </button>

          <button
            onClick={handleDownloadCsv}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Baixar planilha CSV com os dados atuais e atualizados"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Baixar Planilha</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-[#1f2b3a] pb-2">
        <button
          type="button"
          onClick={() => setCatalogSection('vitrine')}
          className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${catalogSection === 'vitrine' ? 'bg-[#1768ff] border-[#1768ff] text-white' : 'bg-[#121922] border-[#1f2b3a] text-slate-400 hover:text-white'}`}
        >
          Vitrine Geral
        </button>
        <button
          type="button"
          onClick={() => setCatalogSection('spreadsheet')}
          className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${catalogSection === 'spreadsheet' ? 'bg-[#13e1d3] border-[#13e1d3] text-[#071118]' : 'bg-[#121922] border-[#1f2b3a] text-slate-400 hover:text-white'}`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5 inline-block mr-1.5" />
          Planilha Geral
        </button>
      </div>

      {catalogSection === 'vitrine' ? (

      <div className="space-y-6">

      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {vitrines.map(v => {
          const active = activeVitrine === v.id;
          const count = scopedProducts.filter(p => v.id === 'all' || p.store.toLowerCase() === v.id.toLowerCase()).length;
          return (
            <button
              key={v.id}
              onClick={() => setActiveVitrine(v.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 shrink-0 border ${
                active 
                  ? 'bg-gradient-to-r ' + v.color + ' text-white shadow-lg border-transparent'
                  : 'bg-[#121922] text-slate-400 border-[#1f2b3a] hover:text-white hover:border-slate-700'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{v.label}</span>
              <span className={`px-2 py-0.2 rounded-full text-[10px] ${active ? 'bg-black/30 text-white' : 'bg-slate-800 text-slate-300'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Vitrine Overview Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-[#121922] border border-[#1f2b3a]">
        <div>
          <span className="text-[11px] text-slate-400 font-medium">Produtos na Vitrine</span>
          <div className="text-lg font-bold text-white mt-0.5">{vitrineProducts.length} itens</div>
        </div>
        <div>
          <span className="text-[11px] text-slate-400 font-medium">Ticket MÃ©dio</span>
          <div className="text-lg font-bold text-slate-200 mt-0.5">
            {avgVitrinePrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
          </div>
        </div>
        <div>
          <span className="text-[11px] text-slate-400 font-medium">ComissÃ£o Total Estimada</span>
          <div className="text-lg font-bold text-emerald-400 mt-0.5">
            {estimatedVitrineCommission.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
          </div>
        </div>
        <div>
          <span className="text-[11px] text-slate-400 font-medium">Marketplace Ativo</span>
          <div className="text-xs font-bold text-[#13e1d3] mt-1.5 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#13e1d3]" />
            {activeVitrine === 'all' ? 'Consolidado' : activeVitrine}
          </div>
        </div>
      </div>

      {/* Search Bar + Filtros */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Buscar por nome, categoria ou loja em ${activeVitrine === 'all' ? 'todos os marketplaces' : activeVitrine}...`}
            className="w-full bg-[#121922] border border-[#1f2b3a] rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#13e1d3]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} className="bg-[#121922] border border-[#1f2b3a] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#13e1d3]">
            <option value="all">Todas as categorias</option>
            {categories.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
          </select>
          <div className="flex items-center gap-1.5 bg-[#121922] border border-[#1f2b3a] rounded-xl px-3 py-1.5">
            <span className="text-[10px] text-slate-400 uppercase font-bold">PreÃ§o</span>
            <input type="number" min="0" step="0.01" value={filterMinPrice} onChange={(e) => setFilterMinPrice(e.target.value)} placeholder="mÃ­n" className="w-16 bg-transparent text-xs text-white focus:outline-none placeholder:text-slate-600" />
            <span className="text-slate-500 text-xs">â€“</span>
            <input type="number" min="0" step="0.01" value={filterMaxPrice} onChange={(e) => setFilterMaxPrice(e.target.value)} placeholder="mÃ¡x" className="w-16 bg-transparent text-xs text-white focus:outline-none placeholder:text-slate-600" />
          </div>
          <div className="flex items-center gap-2 bg-[#121922] border border-[#1f2b3a] rounded-xl px-3 py-1.5">
            <span className="text-[10px] text-slate-400 uppercase font-bold">Desconto mÃ­n.</span>
            <input type="range" min="0" max="90" step="5" value={filterMinDiscount} onChange={(e) => setFilterMinDiscount(Number(e.target.value))} className="w-24 accent-[#13e1d3] cursor-pointer" />
            <span className="text-xs text-emerald-400 font-bold w-9">{filterMinDiscount}%</span>
          </div>
          {(filterCategory !== 'all' || filterMinPrice || filterMaxPrice || filterMinDiscount > 0) && (
            <button type="button" onClick={() => { setFilterCategory('all'); setFilterMinPrice(''); setFilterMaxPrice(''); setFilterMinDiscount(0); }} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer">Limpar filtros</button>
          )}
          <span className="text-[11px] text-slate-500 ml-auto font-mono">{filteredProducts.length} itens Â· pÃ¡g. {page}/{totalPages}</span>
        </div>
      </div>

      {/* Product Cards Grid (paginado: 40 por pÃ¡gina) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {pagedProducts.map((p) => {
          const discount = p.oldPrice
            ? Math.round(((p.oldPrice - p.price) / p.oldPrice) * 100)
            : 0;
          const estimatedCommission = (p.price * 0.12).toFixed(2);
          const isOut = p.inStock === false;

          return (
            <div
              key={p.id}
              className={`rounded-2xl bg-[#121922] border transition-all shadow-md group flex flex-col justify-between overflow-hidden ${
                isOut ? 'border-rose-900/60 opacity-80' : 'border-[#1f2b3a] hover:border-slate-600'
              }`}
            >
              {/* Image & Marketplace Tag */}
              <div className="relative h-44 bg-[#0a0f16] overflow-hidden">
                {p.image ? (
                  <img
                    src={resolvedImages[p.id] || p.image}
                    alt={p.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0.15'; }}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-600">
                    <ShoppingBag className="w-8 h-8" />
                  </div>
                )}

                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md text-[11px] font-bold bg-black/75 backdrop-blur-md text-white border border-white/10">
                  {p.store}
                </div>

                {isOut ? (
                  <div className="absolute top-3 right-3 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-700 text-white shadow-md flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    <span>Esgotado</span>
                  </div>
                ) : discount > 0 ? (
                  <div className="absolute top-3 right-3 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-600 text-white shadow-md">
                    -{discount}% OFF
                  </div>
                ) : null}
              </div>

              {/* Card Body */}
              <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                    {p.category}
                  </span>
                  <h3 className="text-sm font-semibold text-slate-100 line-clamp-2 mt-0.5" title={p.title}>
                    {p.title}
                  </h3>
                </div>

                {/* Price & Margins */}
                <div className="space-y-1 pt-2 border-t border-slate-800">
                  <div className="flex items-baseline gap-2">
                    <span className="text-lg font-bold text-emerald-400">
                      {p.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </span>
                    {p.oldPrice && (
                      <span className="text-xs text-slate-500 line-through">
                        {p.oldPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>ComissÃ£o est. (~12%): <b className="text-emerald-400">R$ {estimatedCommission}</b></span>
                    <span>â˜… {p.rating} ({p.sales} vendas)</span>
                  </div>
                </div>

                {/* Marketplace do Facebook Button (Restored on Vitrine!) */}
                <button
                  onClick={() => handleOpenFacebookMarketplaceModal(p)}
                  className="w-full py-1.5 px-3 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 text-blue-400 border border-blue-500/30 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  title="Publicar ou preparar anÃºncio no Facebook Marketplace"
                >
                  <Facebook className="w-3.5 h-3.5 text-blue-400" />
                  <span>Publicar no Facebook Marketplace</span>
                </button>

                {/* Action Buttons: Copiar Link & Disparar VIP */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    onClick={() => handleCopyLink(p)}
                    className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedId === p.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === p.id ? 'Copiado!' : 'Copiar Link'}</span>
                  </button>

                  <button
                    onClick={() => onBroadcastOffer(p)}
                    className="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Disparar VIP</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* PaginaÃ§Ã£o: 40 itens por pÃ¡gina */}
      {filteredProducts.length > PAGE_SIZE && (
        <div className="flex items-center justify-center gap-2 pt-1">
          <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="px-3 py-2 rounded-xl bg-[#121922] border border-[#1f2b3a] text-slate-300 text-xs cursor-pointer disabled:opacity-40">â€¹ Anterior</button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).filter((n) => n === 1 || n === totalPages || Math.abs(n - page) <= 1).map((n, idx, arr) => (
            <React.Fragment key={n}>
              {idx > 0 && arr[idx - 1] !== n - 1 && <span className="text-slate-600 text-xs">â€¦</span>}
              <button type="button" onClick={() => setPage(n)} className={`w-9 h-9 rounded-xl text-xs font-bold cursor-pointer border ${n === page ? 'bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white border-transparent' : 'bg-[#121922] border-[#1f2b3a] text-slate-300 hover:text-white'}`}>{n}</button>
            </React.Fragment>
          ))}
          <button type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="px-3 py-2 rounded-xl bg-[#121922] border border-[#1f2b3a] text-slate-300 text-xs cursor-pointer disabled:opacity-40">PrÃ³xima â€º</button>
        </div>
      )}

      </div>
      ) : (
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] overflow-hidden">
          <div className="p-4 border-b border-[#1f2b3a] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">Planilha Geral do Projeto</h2>
              <p className="text-[11px] text-slate-400 mt-1">{scopedProducts.length} produtos vinculados ao projeto ativo.</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setShowUploadModal(true)} className="px-3 py-2 rounded-xl bg-[#1768ff] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Importar CSV
              </button>
              <button type="button" onClick={handleDownloadCsv} disabled={!scopedProducts.length} className="px-3 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                <Download className="w-3.5 h-3.5" /> Exportar
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0e141c] text-slate-400 uppercase tracking-wider text-[10px]">
                <tr><th className="px-4 py-3">Produto</th><th className="px-4 py-3">Marketplace</th><th className="px-4 py-3">Categoria</th><th className="px-4 py-3">PreÃ§o</th><th className="px-4 py-3">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-[#1f2b3a]">
                {scopedProducts.map((product) => (
                  <tr key={product.id} className="hover:bg-[#17212e]">
                    <td className="px-4 py-3 text-slate-200 font-medium">{product.title}</td>
                    <td className="px-4 py-3 text-slate-400">{product.store}</td>
                    <td className="px-4 py-3 text-slate-400">{product.category}</td>
                    <td className="px-4 py-3 text-emerald-400 font-semibold">R$ {product.price.toFixed(2)}</td>
                    <td className="px-4 py-3"><span className={product.inStock === false ? 'text-rose-400' : 'text-emerald-400'}>{product.inStock === false ? 'IndisponÃ­vel' : 'DisponÃ­vel'}</span></td>
                  </tr>
                ))}
                {!scopedProducts.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">Nenhum produto neste projeto.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL 1: Upload de Planilhas (CSV / TSV / XLSX) */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121922] border border-[#25364b] rounded-2xl max-w-2xl w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-[#13e1d3]" />
                <h3 className="text-base font-bold text-white">Importar Produtos por Planilha</h3>
              </div>
              <button
                onClick={() => {
                  setShowUploadModal(false);
                  setParsedCsvProducts([]);
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-400">
              FaÃ§a o upload de planilhas CSV com os produtos do seu marketplace (Mercado Livre, Shopee, Amazon ou Magalu). O sistema detecta automaticamente tÃ­tulos, preÃ§os, links de afiliado e categorias.
            </p>

            {/* Drag & Drop File Selector */}
            <div 
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-[#1f2b3a] hover:border-[#13e1d3] bg-[#0c1219] p-8 rounded-2xl text-center cursor-pointer transition-colors space-y-3"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,.tsv"
                onChange={handleFileChange}
                className="hidden"
              />
              <Upload className="w-10 h-10 text-[#13e1d3] mx-auto opacity-80" />
              <div>
                <p className="text-sm font-semibold text-white">
                  {csvFileName ? `Arquivo: ${csvFileName}` : 'Clique para selecionar a planilha (.CSV / .TSV)'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Formatos suportados: CSV separado por ponto e vÃ­rgula (;) ou vÃ­rgula (,)
                </p>
              </div>
            </div>

            {/* Template Download Option */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#16202c] border border-slate-800 text-xs text-slate-300">
              <span>Precisa de um modelo pronto com as colunas corretas?</span>
              <button
                onClick={handleDownloadTemplate}
                className="text-[#13e1d3] font-bold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar Modelo CSV</span>
              </button>
            </div>

            {/* Preview of Parsed Products */}
            {parsedCsvProducts.length > 0 && (
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">
                    PrÃ©-visualizaÃ§Ã£o: {parsedCsvProducts.length} produtos identificados
                  </span>
                  <div className="flex items-center gap-3 text-xs text-slate-300">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={importMode === 'append'}
                        onChange={() => setImportMode('append')}
                      />
                      <span>Adicionar aos existentes</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={importMode === 'replace'}
                        onChange={() => setImportMode('replace')}
                      />
                      <span>Substituir vitrine</span>
                    </label>
                  </div>
                </div>

                <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800 bg-[#0a0e14] text-xs">
                  {parsedCsvProducts.slice(0, 10).map((prod, idx) => (
                    <div key={idx} className="p-2.5 flex items-center justify-between gap-3">
                      <div className="truncate flex-1">
                        <span className="font-semibold text-white">{prod.title}</span>
                        <div className="text-[10px] text-slate-400">
                          {prod.store} Â· {prod.category}
                        </div>
                      </div>
                      <span className="font-bold text-emerald-400 shrink-0">
                        R$ {prod.price.toFixed(2)}
                      </span>
                    </div>
                  ))}
                  {parsedCsvProducts.length > 10 && (
                    <div className="p-2 text-center text-[11px] text-slate-500">
                      + mais {parsedCsvProducts.length - 10} produtos na lista
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                onClick={() => {
                  setShowUploadModal(false);
                  setParsedCsvProducts([]);
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>

              <button
                onClick={handleConfirmImport}
                disabled={parsedCsvProducts.length === 0}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-lg disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>Confirmar e Importar {parsedCsvProducts.length > 0 ? `(${parsedCsvProducts.length})` : ''}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Publicar no Facebook Marketplace */}
      {facebookModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121922] border border-[#25364b] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Facebook className="w-5 h-5 text-blue-400" />
                <h3 className="text-base font-bold text-white">Publicar no Facebook Marketplace</h3>
              </div>
              <button
                onClick={() => setFacebookModalProduct(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <p className="text-xs text-slate-400">Produto selecionado:</p>
              <h4 className="text-sm font-semibold text-white mt-0.5">{facebookModalProduct.title}</h4>
              <p className="text-xs text-emerald-400 font-bold mt-1">
                PreÃ§o: R$ {facebookModalProduct.price.toFixed(2)}
              </p>
            </div>

            {/* Marketplace Parameters */}
            <div className="space-y-3 pt-2 border-t border-slate-800">
              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Cidade / LocalizaÃ§Ã£o do AnÃºncio
                </label>
                <input
                  type="text"
                  value={marketplaceLocation}
                  onChange={(e) => setMarketplaceLocation(e.target.value)}
                  placeholder="Ex: SÃ£o Paulo - SP"
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={marketplaceDelivery}
                    onChange={(e) => setMarketplaceDelivery(e.target.checked)}
                  />
                  <span>Oferecer envio / entrega disponÃ­vel</span>
                </label>

                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <span>Compartilhar em:</span>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    value={marketplaceGroups}
                    onChange={(e) => setMarketplaceGroups(parseInt(e.target.value) || 0)}
                    className="w-12 bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-center text-white"
                  />
                  <span>grupos</span>
                </div>
              </div>

              {/* Pre-formatted Description compliant with FB */}
              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1">
                  Texto Otimizado para o Marketplace (sem links proibidos)
                </label>
                <textarea
                  readOnly
                  rows={5}
                  value={getFacebookMarketplaceText(facebookModalProduct)}
                  className="w-full bg-[#0a0e14] border border-slate-800 rounded-xl p-2.5 text-xs text-slate-300 font-sans"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-800">
              <button
                onClick={handleCopyFacebookMarketplaceText}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedMarketplace ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedMarketplace ? 'Copiado!' : 'Copiar Texto'}</span>
              </button>

              <button
                onClick={handleOpenFacebookMarketplace}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-lg"
              >
                <Facebook className="w-4 h-4" />
                <span>Abrir Facebook Marketplace</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
