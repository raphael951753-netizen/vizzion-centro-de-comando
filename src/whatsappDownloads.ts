const databaseName = 'vizzion-local-file-access';
const storeName = 'handles';
const handleKey = 'whatsapp-downloads';
let cachedDirectoryHandle: ReadableDirectoryHandle | null | undefined;

interface ReadableDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission(descriptor: { mode: 'read' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission(descriptor: { mode: 'read' }): Promise<'granted' | 'denied' | 'prompt'>;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?(options: { id: string; mode: 'read' }): Promise<FileSystemDirectoryHandle>;
}

export interface WhatsAppDownloadsDirectoryStatus {
  name: string;
  permission: 'granted' | 'denied' | 'prompt';
  permissionError?: string;
}

const openDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(databaseName, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(storeName);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Não foi possível abrir o armazenamento local da Vizzion.'));
});

const getDirectoryHandle = async () => {
  if (cachedDirectoryHandle !== undefined) return cachedDirectoryHandle;
  const database = await openDatabase();
  return new Promise<ReadableDirectoryHandle | null>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).get(handleKey) as IDBRequest<FileSystemDirectoryHandle | undefined>;
    request.onsuccess = () => {
      cachedDirectoryHandle = request.result ? request.result as ReadableDirectoryHandle : null;
      resolve(cachedDirectoryHandle);
    };
    request.onerror = () => reject(request.error || new Error('Não foi possível recuperar a pasta de downloads autorizada.'));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Não foi possível ler a autorização da pasta de downloads.'));
    };
  });
};

const saveDirectoryHandle = async (handle: FileSystemDirectoryHandle) => {
  const database = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    transaction.objectStore(storeName).put(handle, handleKey);
    transaction.oncomplete = () => {
      database.close();
      cachedDirectoryHandle = handle as ReadableDirectoryHandle;
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Não foi possível salvar a autorização da pasta de downloads.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error('O armazenamento da autorização da pasta foi cancelado.'));
    };
  });
};

export const chooseWhatsAppDownloadsDirectory = async () => {
  const pickerWindow = window as DirectoryPickerWindow;
  if (typeof pickerWindow.showDirectoryPicker !== 'function') {
    throw new Error('Este Chrome não oferece acesso autorizado à pasta de downloads.');
  }
  const selectedHandle = await pickerWindow.showDirectoryPicker({
    id: 'vizzion-whatsapp-downloads',
    mode: 'read',
  });
  const handle = selectedHandle as ReadableDirectoryHandle;
  await saveDirectoryHandle(handle);
  try {
    return {
      name: handle.name,
      permission: await handle.queryPermission({ mode: 'read' }),
    } satisfies WhatsAppDownloadsDirectoryStatus;
  } catch (error) {
    return {
      name: handle.name,
      permission: 'prompt',
      permissionError: error instanceof Error ? error.message : String(error),
    } satisfies WhatsAppDownloadsDirectoryStatus;
  }
};

export const authorizeWhatsAppDownloadsDirectory = async (): Promise<WhatsAppDownloadsDirectoryStatus> => {
  const handle = cachedDirectoryHandle === undefined
    ? await getDirectoryHandle()
    : cachedDirectoryHandle;
  if (!handle) throw new Error('Nenhuma pasta de downloads está salva. Selecione a pasta primeiro.');
  try {
    return {
      name: handle.name,
      permission: await handle.requestPermission({ mode: 'read' }),
    };
  } catch (error) {
    return {
      name: handle.name,
      permission: 'prompt',
      permissionError: error instanceof Error ? error.message : String(error),
    };
  }
};

export const getWhatsAppDownloadsDirectoryStatus = async (): Promise<WhatsAppDownloadsDirectoryStatus> => {
  const handle = await getDirectoryHandle();
  if (!handle) return { name: '', permission: 'prompt' };
  return {
    name: handle.name,
    permission: await handle.queryPermission({ mode: 'read' }),
  };
};

export const readDownloadedWhatsAppVideo = async (downloadPath: string) => {
  const parts = String(downloadPath || '').split(/[\\/]/);
  const fileName = parts.pop() || '';
  const parentName = parts.pop() || '';
  if (!fileName || !/\.mp4$/i.test(fileName)) {
    throw new Error('O Chrome concluiu o download, mas o arquivo não tem nome MP4.');
  }

  const handle = await getDirectoryHandle();
  if (!handle) throw new Error('Selecione a pasta de downloads do Chrome nas Configurações da Vizzion.');
  if (await handle.queryPermission({ mode: 'read' }) !== 'granted') {
    throw new Error('A pasta continua salva, mas o Chrome precisa de autorização de leitura. Clique em “Autorizar acesso” nas Configurações da Vizzion; não é necessário selecionar a pasta novamente.');
  }
  if (parentName.toLocaleLowerCase() !== handle.name.toLocaleLowerCase()) {
    throw new Error(`O Chrome salvou o vídeo em “${parentName}”, mas a pasta autorizada é “${handle.name}”. Atualize a pasta nas Configurações.`);
  }

  const fileHandle = await handle.getFileHandle(fileName);
  const downloadedFile = await fileHandle.getFile();
  if (downloadedFile.size <= 0) throw new Error('O arquivo baixado está vazio.');
  if (downloadedFile.size > 50 * 1024 * 1024) throw new Error('O vídeo excede o limite de 50 MB.');
  return new File([downloadedFile], fileName, {
    type: downloadedFile.type || 'video/mp4',
    lastModified: downloadedFile.lastModified,
  });
};
