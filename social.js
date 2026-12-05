// Instagram / Facebook / TikTok / YouTube Studio.
// Estes sites mudam a interface com frequência: cada rede tem sua função abaixo e os
// A publicação automática é opcional e só tenta clicar quando o usuário a habilita no painel.
(() => {
  const SOCIAL_VERSION = '2026-11-19-queue-native-tabs-1';
  if (window.__CC_social_version === SOCIAL_VERSION) return;
  window.__CC_social = 1;
  const CC = window.__CC;
  const host = location.hostname;

  const need = (v, msg) => { if (!v) throw new Error(msg); return v; };
  const btnOf = (el) => el && (el.closest('a,button,div[role="button"]') || el);
  const captureStatuses = () => new Map([...document.querySelectorAll('[role="alert"],[role="status"]')]
    .map((el) => [el, String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()]));
  const hasSuccessStatus = (pattern, previousStatuses) => [...document.querySelectorAll('[role="alert"],[role="status"]')]
    .some((el) => {
      const text = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      return text && previousStatuses.get(el) !== text && pattern.test(text);
    });
  const waitForSubmission = async (network, completed) => {
    CC.banner(`${network}: aguardando a confirmação da plataforma antes de iniciar a próxima publicação...`);
    const result = await CC.waitFor(completed, 10 * 60 * 1000, 1000);
    need(result, `${network}: a plataforma não confirmou a conclusão em até 10 minutos. Verifique a publicação antes de tentar novamente.`);
  };

  // Preenche os editores de legenda do Instagram/Facebook sem disparar paste sintético
  // seguido de fallback (combinação que pode duplicar o texto em editores React).
  const setSocialCaption = (el, value) => {
    const text = String(value ?? '');
    el.focus();
    if (!el.isContentEditable) {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, text); else el.value = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand('delete');
    const lines = text.split('\n');
    lines.forEach((line, index) => {
      if (index) document.execCommand('insertLineBreak');
      if (line) document.execCommand('insertText', false, line);
    });
    // execCommand('insertText'/'delete') já dispara os eventos de edição do navegador.
    // Não disparar um segundo InputEvent manual aqui: Instagram/Facebook podem processá-lo
    // como uma nova inserção e duplicar a legenda.
  };

  async function instagram({ text, file, files, autoPost, scheduledFor, queueManaged }) {
    files = (files && files.length ? files : (file ? [file] : []));
    need(files.length, 'Instagram exige imagem ou vídeo.');
    let composer = document.querySelector('div[role="dialog"][aria-label="Criar novo post"]');
    if (!composer) {
      const scheduledContentCreate = [...document.querySelectorAll('button,[role="button"],div[role="button"]')].find((element) => /^(programar conteudo|schedule content|create content)$/.test(normalizeSocialLabel(element.innerText || element.getAttribute('aria-label'))));
      const createIcon = scheduledContentCreate || await CC.waitFor(
        () => document.querySelector('svg[aria-label="Novo post"],svg[aria-label="New post"],svg[aria-label="Criar"],svg[aria-label="Create"]'),
        8000
      );
      if (createIcon) { btnOf(createIcon).click(); await CC.sleep(900); }
      const item = [...document.querySelectorAll('a,button,div[role="button"],span')].find((element) => /^(publicacao|post|reel)$/.test(normalizeSocialLabel(element.innerText || element.getAttribute('aria-label'))));
      if (item) { btnOf(item).click(); await CC.sleep(700); }
    }


    const visible = (el) => {
      if (!el || !el.isConnected || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
    };
    const modalRoot = () => document.querySelector('div[role="dialog"]') || document;
    const input = need(await CC.waitFor(() => document.querySelector('input[type="file"]'), 15000), 'Campo de upload do Instagram não apareceu.');
    const videoPost = files.length === 1 && files[0].type.startsWith('video/');
    const mediaSelector = videoPost ? 'video, img' : 'img';
    const previousMedia = new Map([...document.querySelectorAll(mediaSelector)]
      .map((el) => [el, el.currentSrc || el.src || '']));
    CC.attach(input, files);

    const preview = await CC.waitFor(() => [...modalRoot().querySelectorAll(mediaSelector)].find((el) => {
      if (!visible(el)) return false;
      if (previousMedia.has(el) && previousMedia.get(el) === (el.currentSrc || el.src || '')) return false;
      if (videoPost && el.tagName === 'VIDEO') return el.readyState >= HTMLMediaElement.HAVE_METADATA && el.videoWidth > 0 && el.videoHeight > 0;
      return el.complete && el.naturalWidth > 0 && el.naturalHeight > 0;
    }) || null, 30000, 300);
    need(preview, `Instagram não confirmou a prévia do ${videoPost ? 'vídeo' : 'arquivo enviado'}. A postagem foi interrompida para revisão manual.`);

    if (videoPost) {
      const rect = preview.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const startY = Math.round(rect.top + rect.height / 2);
      const deltaY = Math.min(100, Math.max(0, window.innerHeight - startY - 8));
      need(deltaY >= 80, 'Instagram: não há espaço suficiente para ajustar o enquadramento do vídeo. Ajuste a prévia manualmente.');
      const pointerId = 41;
      const pointerEvent = (type, clientY) => new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true,
        button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY,
      });
      preview.dispatchEvent(pointerEvent('pointerdown', startY));
      preview.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: x, clientY: startY }));
      for (let step = 1; step <= 4; step += 1) {
        const clientY = Math.round(startY + deltaY * step / 4);
        preview.dispatchEvent(pointerEvent('pointermove', clientY));
        preview.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: x, clientY }));
        await CC.sleep(40);
      }
      preview.dispatchEvent(pointerEvent('pointerup', startY + deltaY));
      preview.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: x, clientY: startY + deltaY }));
      CC.banner('Instagram: tentei deslocar o vídeo cerca de 100 px para baixo; confira o enquadramento antes de prosseguir.');
      await CC.sleep(400);
    }

    // O editor de legenda só é considerado pronto depois que o upload e as etapas de edição avançam.
    const capSel = 'div[aria-label*="legenda" i][contenteditable="true"],div[aria-label*="caption" i][contenteditable="true"],div[contenteditable="true"][role="textbox"],textarea[aria-label*="legenda" i],textarea[aria-label*="caption" i]';
    const captionField = () => [...modalRoot().querySelectorAll(capSel)].find(visible) || null;
    const nextButton = () => {
      const root = modalRoot();
      const candidates = [...root.querySelectorAll('button,div[role="button"]')].filter((el) =>
        visible(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
      return candidates.find(el => /^(Avançar|Avancar|Next)$/i.test((el.innerText || el.getAttribute('aria-label') || '').trim())) || null;
    };

    let cap = null;
    for (let step = 0; !cap && step < 4; step += 1) {
      cap = captionField();
      if (cap) break;
      const next = nextButton();
      if (!next) break;
      const before = String(modalRoot().innerText || '').replace(/\s+/g, ' ').trim();
      CC.clickDeep(next);
      const progressed = await CC.waitFor(() => {
        const field = captionField();
        const current = String(modalRoot().innerText || '').replace(/\s+/g, ' ').trim();
        return field || current !== before;
      }, 10000, 250);
      cap = captionField() || null;
      need(progressed, 'Instagram não confirmou o avanço da etapa. Parei sem repetir o clique; confira a tela e avance manualmente.');
    }
    cap = cap || await CC.waitFor(captionField, 5000, 250);
    need(cap, 'Instagram: não encontrei a caixa de legenda depois de avançar pelas telas de edição. O conteúdo foi mantido na tela para revisão manual.');
    setSocialCaption(cap, text);
    await CC.sleep(300);
    const probe = String(text || '').trim().slice(0, 12);
    if (probe && !String(cap.innerText || cap.value || '').includes(probe)) {
      throw new Error('Instagram: a caixa de legenda apareceu, mas o texto não foi confirmado. Clique na caixa e tente novamente.');
    }
    if (queueManaged && scheduledFor && Date.parse(scheduledFor) > Date.now() + 60_000) {
      return scheduleInstagramPost(scheduledFor);
    }
    if (autoPost) {
      await CC.sleep(1200);
      const share = CC.findByText('div[role=button],button', /^(Compartilhar|Share)$/i);
      if (!share) throw new Error('Publicação automática: botão Compartilhar não encontrado.');
      const dialog = share.closest('[role="dialog"]') || document.querySelector('[role="dialog"]');
      const previousStatuses = captureStatuses();
      share.click();
      await waitForSubmission('Instagram', () =>
        (dialog ? !dialog.isConnected : false) ||
        hasSuccessStatus(/publicação foi compartilhada|post has been shared|shared your post/i, previousStatuses)
      );
      return 'Instagram confirmou o envio da publicação.';
    }
    return 'Foto carregada; telas de enquadramento/filtros avançadas e legenda preenchida. Revise e clique em Compartilhar.';
  }

  const normalizeSocialLabel = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const setControlledValue = (element, value) => {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (setter) setter.call(element, value); else element.value = value;
    element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: String(value) }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  };
  async function scheduleInstagramPost(scheduledFor) {
    const timestamp = Date.parse(String(scheduledFor || ''));
    if (!Number.isFinite(timestamp) || timestamp <= Date.now()) throw new Error('Instagram scheduling time has expired.');
    const root = document.querySelector('[role="dialog"][aria-label="Criar novo post"]') || document.querySelector('[role="dialog"]');
    need(root, 'Instagram schedule composer was not found.');
    const date = new Date(timestamp);
    const fullDate = date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
    let dateButton = [...root.querySelectorAll('button,[role="button"]')].find((element) => /\d{4}/.test(String(element.innerText || element.getAttribute('aria-label') || '')));
    if (dateButton && !normalizeSocialLabel(`${dateButton.innerText || ''} ${dateButton.getAttribute('aria-label') || ''}`).includes(normalizeSocialLabel(fullDate))) {
      CC.clickDeep(dateButton);
      const day = String(date.getDate());
      const month = date.toLocaleDateString('pt-BR', { month: 'long' });
      const target = await CC.waitFor(() => [...document.querySelectorAll('[role="gridcell"],button,[role="button"]')].find((element) => {
        const label = normalizeSocialLabel(`${element.getAttribute('aria-label') || ''} ${element.innerText || ''}`);
        return element.getClientRects().length && label.includes(day) && label.includes(normalizeSocialLabel(month)) && label.includes(String(date.getFullYear())) && !element.disabled;
      }) || null, 7000);
      need(target, 'Instagram did not show the requested day in its calendar.');
      CC.clickDeep(target);
    }
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    const hourField = root.querySelector('input[aria-label="Hours"],input[aria-label*="Hora" i]');
    const minuteField = root.querySelector('input[aria-label="Minutes"],input[aria-label*="Minuto" i]');
    need(hourField && minuteField, 'Instagram did not show hour and minute fields.');
    setControlledValue(hourField, hour);
    setControlledValue(minuteField, minute);
    await CC.sleep(250);
    need(hourField.value === hour && minuteField.value === minute, 'Instagram did not confirm the requested time.');
    const program = [...root.querySelectorAll('button,[role="button"]')].find((element) =>
      /^(programar|schedule)$/i.test(normalizeSocialLabel(element.innerText || element.getAttribute('aria-label'))));
    need(program, 'Instagram did not show the schedule action.');
    const before = root;
    CC.clickDeep(program);
    const saved = await CC.waitFor(() => !before.isConnected || !before.getClientRects().length ||
      /programado|scheduled/i.test(normalizeSocialLabel(document.body.innerText)), 15000);
    need(saved, 'Instagram did not confirm the scheduled post.');
    return 'Instagram confirmed the post schedule.';
  }

  const formatFacebookDate = (date) => {
    const months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    return `${date.getDate()} de ${months[date.getMonth()]} de ${date.getFullYear()}`;
  };
  async function scheduleFacebookPost(root, scheduledFor) {
    const timestamp = Date.parse(String(scheduledFor || ''));
    if (!Number.isFinite(timestamp) || timestamp <= Date.now()) throw new Error('Facebook scheduling time has expired.');
    const findDialog = () => [...document.querySelectorAll('[role="dialog"]')].find((element) =>
      element.getClientRects().length && normalizeSocialLabel(element.getAttribute('aria-label')).includes('opcoes de programacao')) || null;
    let dialog = findDialog();
    if (!dialog) {
      const scheduleButton = [...root.querySelectorAll('button,[role="button"]')].find((element) =>
        /^(programar|schedule)$/.test(normalizeSocialLabel(element.innerText || element.getAttribute('aria-label'))));
      need(scheduleButton, 'Facebook: schedule control was not found.');
      CC.clickDeep(scheduleButton);
      dialog = await CC.waitFor(findDialog, 8000);
    }
    need(dialog, 'Facebook did not open schedule options.');
    const date = new Date(timestamp);
    const fields = [...dialog.querySelectorAll('input[role="combobox"]')];
    const dateField = fields.find((field) => /\d{1,2}.*\d{4}/.test(field.value)) || fields[0];
    const timeField = fields.find((field) => field !== dateField) || fields[1];
    need(dateField && timeField, 'Facebook did not show date and time fields.');
    const dateValue = formatFacebookDate(date);
    const timeValue = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false });
    setControlledValue(dateField, dateValue);
    setControlledValue(timeField, timeValue);
    await CC.sleep(250);
    need(dateField.value === dateValue && timeField.value === timeValue, 'Facebook did not confirm the requested date and time.');
    const confirm = [...dialog.querySelectorAll('button,[role="button"]')].find((element) =>
      /^(programar para mais tarde|schedule for later)$/.test(normalizeSocialLabel(element.innerText || element.getAttribute('aria-label'))));
    need(confirm, 'Facebook did not show the schedule save button.');
    CC.clickDeep(confirm);
    const saved = await CC.waitFor(() => !dialog.isConnected || !dialog.getClientRects().length, 12000);
    need(saved, 'Facebook did not confirm the scheduled post was saved.');
    return 'Facebook confirmed the post schedule.';
  }

  async function facebook({ text, file, files, autoPost, scheduledFor, queueManaged }) {
    files = (files && files.length ? files : (file ? [file] : []));
    const visible = (element) => {
      if (!element?.isConnected) return false;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' &&
        style.visibility !== 'hidden' && style.opacity !== '0';
    };
    const isCreatePage = /^\/post\/create\/?$/.test(location.pathname);
    const trigger = isCreatePage ? null : await CC.waitFor(() => [...document.querySelectorAll('div[role="button"],button')]
      .filter(visible)
      .filter((element) => /no que voce esta pensando|what's on your mind/.test(normalizeSocialLabel(`${element.innerText || ''} ${element.getAttribute('aria-label') || ''}`)))
      .sort((left, right) => String(left.innerText || '').length - String(right.innerText || '').length)[0] || null, 10000);
    if (!isCreatePage) {
      need(trigger, 'Caixa de cria??o do Facebook n?o encontrada.');
      CC.diagnostic?.('facebook_post_trigger_found', { href: location.href });
      CC.clickDeep(trigger);
    }
    const activeDialog = () => [...document.querySelectorAll('div[role="dialog"]')]
      .filter(visible)
      .reverse()
      .find((element) => [...element.querySelectorAll('[contenteditable="true"]')].some(visible)) || (isCreatePage && [...document.querySelectorAll('[contenteditable="true"][role="textbox"]')].some(visible) ? document : null);
    let dialog = await CC.waitFor(activeDialog, isCreatePage ? 10000 : 2500);
    if (!dialog && trigger && typeof trigger.click === 'function') {
      CC.diagnostic?.('facebook_post_trigger_native_fallback');
      trigger.click();
      dialog = await CC.waitFor(activeDialog, 10000);
    }
    if (!dialog) {
      CC.diagnostic?.('facebook_post_dialog_missing', {
        href: location.href,
        dialogCount: document.querySelectorAll('div[role="dialog"]').length,
      }, 'error');
      throw new Error('Editor de post do Facebook não abriu.');
    }
    const findCaption = () => {
      const root = activeDialog();
      if (!root) return null;
      const selectors = [
        'div[contenteditable="true"][role="textbox"]',
        '[contenteditable="true"][aria-label*="o que você está pensando" i]',
        '[contenteditable="true"][aria-label*="what are you thinking" i]',
        '[contenteditable="true"][data-placeholder*="o que você está pensando" i]',
        '[contenteditable="true"][data-placeholder*="what are you thinking" i]',
        'div[contenteditable="true"]',
      ];
      for (const selector of selectors) {
        const field = [...root.querySelectorAll(selector)].find(visible);
        if (field) return field;
      }
      return null;
    };
    const caption = need(await CC.waitFor(findCaption, 8000), 'Editor de texto do Facebook não apareceu.');
    CC.banner('Facebook: preenchendo e verificando a descrição...');
    setSocialCaption(caption, text);
    const captionProbe = String(text || '').trim().slice(0, 12).replace(/\s+/g, ' ');
    const captionLoaded = !captionProbe || await CC.waitFor(() =>
      String(caption.innerText || caption.textContent || '').replace(/\s+/g, ' ')
        .includes(captionProbe), 5000, 200);
    need(captionLoaded, 'Facebook abriu o editor, mas não confirmou o texto da publicação. O envio foi interrompido.');

    if (files.length) {
      CC.banner('Facebook: descrição confirmada; anexando a mídia...');
      const uploadDialog = activeDialog() || dialog;
      const previewsBefore = new Map([...uploadDialog.querySelectorAll('img,video')]
        .map((element) => [element, element.currentSrc || element.src || '']));
      const existingInputs = new Set(document.querySelectorAll('input[type="file"]'));
      const photoVideoButton = [...uploadDialog.querySelectorAll('button,[role="button"],label')]
        .find((element) => visible(element) &&
          /(?:foto|photo).*(?:vídeo|video)|(?:vídeo|video).*(?:foto|photo)/i.test(
            `${element.getAttribute('aria-label') || ''} ${element.innerText || element.textContent || ''}`
          ));
      if (photoVideoButton) CC.clickDeep(photoVideoButton);
      const input = need(await CC.waitFor(() => {
        const current = activeDialog();
        const allInputs = [...document.querySelectorAll('input[type="file"]')]
          .filter((candidate) => !candidate.disabled);
        const localInputs = current ? allInputs.filter((candidate) => current.contains(candidate)) : [];
        const newInputs = allInputs.filter((candidate) => !existingInputs.has(candidate));
        const mediaInputs = allInputs.filter((candidate) => /image|video/i.test(candidate.accept || ''));
        const candidates = [...new Set([
          ...localInputs.filter((candidate) => /image|video/i.test(candidate.accept || '')),
          ...newInputs.filter((candidate) => /image|video/i.test(candidate.accept || '')),
          ...mediaInputs,
          ...localInputs.filter((candidate) => !candidate.accept),
          ...newInputs.filter((candidate) => !candidate.accept),
        ])];
        return candidates[0] || null;
      }, 8000), 'Upload de foto/vídeo do Facebook não apareceu.');
      CC.attach(input, files);
      const hasNewPreview = () => {
        const current = activeDialog();
        if (!current) return false;
        return [...current.querySelectorAll('img,video')].some((element) => {
          const src = element.currentSrc || element.src || '';
          const rect = element.getBoundingClientRect();
          return !!src && previewsBefore.get(element) !== src && rect.width >= 80 && rect.height >= 80;
        });
      };
      const uploadAccepted = await CC.waitFor(() =>
        (input.files?.length === files.length &&
          files.every((item, index) => input.files[index]?.name === item.name)) || hasNewPreview(), 30000, 500);
      need(uploadAccepted, 'Facebook não confirmou o recebimento do arquivo de mídia.');
      const previewLoaded = await CC.waitFor(hasNewPreview, 30000, 500);
      need(previewLoaded, 'Facebook recebeu o arquivo, mas não mostrou a prévia da mídia. A publicação foi interrompida sem clicar em Publicar.');
    }
    const finalCaption = need(await CC.waitFor(findCaption, 5000), 'Facebook fechou o editor da descrição durante o preparo da mídia.');
    need(String(finalCaption.innerText || finalCaption.textContent || '').replace(/\s+/g, ' ')
      .includes(captionProbe), 'Facebook perdeu a descrição durante o preparo da mídia. O envio foi interrompido.');
    if (queueManaged && scheduledFor && Date.parse(scheduledFor) > Date.now() + 60_000) return scheduleFacebookPost(dialog, scheduledFor);
    if (autoPost) {
      const publish = need(await CC.waitFor(() => {
        const current = activeDialog();
        return current && [...current.querySelectorAll('button,div[role="button"]')].find((button) =>
          /^(Publicar|Postar|Post)$/i.test(String(button.innerText || button.getAttribute('aria-label') || '').trim()) &&
          !button.disabled && button.getAttribute('aria-disabled') !== 'true');
      }, 15000, 300), 'Publicação automática: botão Publicar não apareceu habilitado.');
      const publishDialog = publish.closest('[role="dialog"]') || activeDialog();
      const previousStatuses = captureStatuses();
      publish.click();
      await waitForSubmission('Facebook', () =>
        (publishDialog ? !publishDialog.isConnected : false) ||
        hasSuccessStatus(/publicação foi publicada|seu post foi publicado|post (?:was )?published|post publicado/i, previousStatuses)
      );
      return 'Facebook confirmou o envio da publicação.';
    }
    return 'Post preparado. Revise e clique em Publicar.';
  }

  const marketplaceVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
  };
  const marketplaceStepDelay = async (ms = 850) => {
    await CC.sleep(ms);
    await CC.sleep(150);
  };
  const isMarketplaceCreatePage = () => location.hostname === 'www.facebook.com' && /^\/marketplace\/create\/item\/?$/.test(location.pathname);
  const ensureMarketplaceCreatePage = () => {
    if (!isMarketplaceCreatePage()) throw new Error(`Facebook Marketplace: rota inesperada (${location.pathname}).`);
  };
  const marketplaceText = (el) => String(el?.innerText || el?.textContent || el?.getAttribute('aria-label') || el?.placeholder || '').trim();
  const isMarketplaceEditPage = () => location.hostname === 'www.facebook.com' && /^\/marketplace\/edit\/?$/.test(location.pathname);
  const marketplaceFormRoot = () => {
    const heading = [...document.querySelectorAll('h1,h2,h3,[role="heading"],div,span')]
      .find((item) => marketplaceVisible(item) && /^item para venda$/i.test(marketplaceText(item).replace(/\s+/g, ' ').trim()) && item.getBoundingClientRect().left < 360);
    if (!heading) return null;
    let root = heading;
    while (root.parentElement && root.parentElement !== document.body) {
      const parent = root.parentElement;
      const rect = parent.getBoundingClientRect();
      if (rect.left >= 0 && rect.left < 360 && rect.width >= 180 && rect.width <= 500 && rect.height >= 400) root = parent;
      else if (rect.width > 500 || rect.left >= 360) break;
      else root = parent;
    }
    return root;
  };
  const marketplaceClick = (re) => {
    const candidates = [...document.querySelectorAll('[role="option"],[role="menuitem"],[role="listbox"] [role="button"],button,[role="button"],a,label,span')]
      .filter((x) => marketplaceVisible(x) && re.test(marketplaceText(x)));
    const el = candidates.sort((a, b) => {
      const exactA = re.test(marketplaceText(a)) && marketplaceText(a).trim().length < 80 ? 1 : 0;
      const exactB = re.test(marketplaceText(b)) && marketplaceText(b).trim().length < 80 ? 1 : 0;
      return exactB - exactA || marketplaceText(a).length - marketplaceText(b).length;
    })[0];
    if (!el) return false;
    const target = el.matches('[role="option"],[role="menuitem"]') ? el : (el.closest('[role="option"],[role="menuitem"]') || el);
    target.scrollIntoView({block: 'center'});
    target.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}));
    target.dispatchEvent(new MouseEvent('mouseup', {bubbles: true}));
    target.click();
    return true;
  };
  const marketplaceClickWait = async (re, timeout = 5000) => {
    const found = await CC.waitFor(() => marketplaceClick(re), timeout, 150);
    if (found) await marketplaceStepDelay();
    return !!found;
  };
  const marketplaceFormClickWait = async (re, timeout = 5000) => {
    const found = await CC.waitFor(() => {
      const formRoot = marketplaceFormRoot();
      if (!formRoot) return null;
      const candidates = [...formRoot.querySelectorAll('button,[role="button"],[role="combobox"]')]
        .filter((el) => marketplaceVisible(el) && re.test(marketplaceText(el).replace(/\s+/g, ' ').trim()))
        .filter((el) => !el.matches('a,[role="link"]') && !el.closest('a,[role="link"]'))
        .sort((a, b) => marketplaceText(a).length - marketplaceText(b).length);
      const element = candidates[0];
      if (!element) return null;
      element.scrollIntoView({ block: 'center' });
      CC.clickDeep(element);
      return element;
    }, timeout, 150);
    if (found) await marketplaceStepDelay();
    return !!found;
  };
  const marketplacePublishWait = async (timeout = 8000) => {
    const found = await CC.waitFor(() => {
      const candidates = [...document.querySelectorAll('button,[role="button"],[role="none"],span')]
        .filter((el) => marketplaceVisible(el) && /^(publicar|publish)$/i.test(marketplaceText(el).replace(/\s+/g, ' ').trim()))
        .sort((a, b) => marketplaceText(a).length - marketplaceText(b).length);
      const element = candidates[0];
      if (!element) return null;
      const target = element.closest('[role="none"],button,[role="button"]') || element;
      target.scrollIntoView({ block: 'center' });
      CC.clickDeep(target);
      return target;
    }, timeout, 150);
    if (found) await marketplaceStepDelay(500);
    return !!found;
  };
  const marketplaceClickExactTextWait = async (re, timeout = 5000) => {
    const found = await CC.waitFor(() => {
      if (!isMarketplaceCreatePage()) return null;
      const formRoot = marketplaceFormRoot();
      if (!formRoot) return null;
      const textNodes = [];
      const walker = document.createTreeWalker(formRoot, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (/mais detalhes|more details/i.test(String(node.nodeValue || '').replace(/\s+/g, ' ').trim())) {
          textNodes.push(node);
        }
      }
      let element = null;
      for (const textNode of textNodes) {
        let current = textNode.parentElement;
        for (let depth = 0; current && current !== formRoot && depth < 8; depth++, current = current.parentElement) {
          if (!marketplaceVisible(current)) continue;
          const text = marketplaceText(current).replace(/\s+/g, ' ').trim();
          const rect = current.getBoundingClientRect();
          const inForm = rect.left >= 0 && rect.left < 360 && rect.top > 120 &&
            rect.width >= 140 && rect.width <= 380 && rect.height >= 30 && rect.height <= 180;
          const safe = !current.matches('a[href],[role="link"]') && !current.closest('a[href],[role="link"]');
          const cardText = /mais detalhes\s+atraia mais interesse incluindo mais detalhes|more details/i.test(text);
          if (inForm && safe && cardText) {
            element = current;
            break;
          }
        }
        if (element) break;
      }
      if (!element) {
        const labels = [...formRoot.querySelectorAll('div,span,p,h1,h2,h3,[role="heading"]')]
          .filter((item) => marketplaceVisible(item) && /^(mais detalhes|more details)$/i.test(marketplaceText(item).replace(/\s+/g, ' ').trim()));
        element = labels[0] || null;
      }
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      if (rect.left >= 360 || rect.top <= 120 || rect.width <= 0 || rect.height <= 0) return null;
      const safe = !element.matches('a[href],[role="link"]') && !element.closest('a[href],[role="link"]');
      if (!safe) return null;
      element.scrollIntoView({block: 'center'});
      CC.clickDeep(element);
      return element;
    }, timeout, 150);
    if (found) {
      await CC.sleep(600);
      if (!isMarketplaceCreatePage()) throw new Error(`Facebook Marketplace: o clique saiu da tela de criação (${location.pathname}).`);
    }
    return !!found;
  };
  const marketplaceField = (re) => [...document.querySelectorAll('input,textarea,[contenteditable="true"],[role="combobox"]')]
    .find((el) => marketplaceVisible(el) && re.test(`${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('name') || ''} ${el.parentElement?.innerText || ''}`));
  const marketplaceDescriptionField = () => {
    const fields = [...document.querySelectorAll('textarea,[contenteditable="true"]')]
      .filter(marketplaceVisible);
    return fields.find((el) => /descri[cç][aã]o|description/i.test(`${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('name') || ''} ${el.parentElement?.innerText || ''}`))
      || fields.find((el) => el.tagName === 'TEXTAREA')
      || null;
  };
  const marketplaceIntegerPrice = (value) => {
    const raw = String(value ?? '').replace(/[^\d,.-]/g, '').trim();
    const normalized = raw.includes(',')
      ? raw.replace(/\./g, '').replace(',', '.')
      : raw.replace(/\.(?=\d{3}(?:\D|$))/g, '');
    const numeric = Number(normalized);
    return Number.isFinite(numeric) ? String(Math.ceil(numeric)) : raw;
  };
  const marketplaceTitle = (value, maxLength = 100) => {
    const normalized = String(value || '').replace(/\s+/g, ' ').trim();
    if (normalized.length <= maxLength) return normalized;
    const shortened = normalized.slice(0, maxLength + 1).replace(/\s+\S*$/, '').trim();
    return (shortened || normalized.slice(0, maxLength)).slice(0, maxLength).trim();
  };
  const marketplaceExactTextRegex = (value) => new RegExp(`^${String(value || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  const marketplaceSet = (el, value) => {
    if (!el) return false;
    const text = String(value ?? '');
    el.focus();
    if (el.isContentEditable) {
      document.execCommand('selectAll');
      document.execCommand('insertText', false, text);
    } else {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, text); else el.value = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  };
  const marketplaceType = async (el, value) => {
    if (!el) return false;
    const text = String(value ?? '');
    el.focus();
    if (el.isContentEditable) {
      document.execCommand('selectAll');
      document.execCommand('delete');
      for (const char of text) {
        document.execCommand('insertText', false, char);
        await CC.sleep(12);
      }
      return true;
    }
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (!setter) return marketplaceSet(el, text);
    setter.call(el, '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    for (const char of text) {
      setter.call(el, String(el.value || '') + char);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: char }));
      await CC.sleep(12);
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  const marketplaceTitleKey = (value) => normalizeMarketplaceText(value).replace(/[^a-z0-9]+/g, ' ').trim();
  const marketplaceEditTaskKey = '__cc_marketplace_edit_task';
  const resumeMarketplaceEditTask = async () => {
    if (window.__CC_marketplaceResumeStarted || host !== 'www.facebook.com') return;
    window.__CC_marketplaceResumeStarted = true;
    let task;
    try { task = JSON.parse(sessionStorage.getItem(marketplaceEditTaskKey) || 'null'); } catch (_) { task = null; }
    if (!task?.title || !task?.description) return;
    try {
      if (location.pathname.startsWith('/marketplace/you/selling')) {
        await CC.sleep(1800);
        const wanted = marketplaceTitleKey(task.title);
        const listing = await CC.waitFor(() => {
          const links = [...document.querySelectorAll('a[href*="/marketplace/item/"]')]
            .filter(marketplaceVisible)
            .map((link) => {
              const href = link.href || link.getAttribute('href') || '';
              const id = href.match(/\/marketplace\/item\/(\d+)/)?.[1] || '';
              const text = marketplaceTitleKey(`${link.innerText || ''} ${link.parentElement?.innerText || ''}`);
              const score = wanted && text.includes(wanted) ? 2 : wanted && wanted.split(' ').filter(token => token.length >= 4 && text.includes(token)).length ? 1 : 0;
              return { id, score };
            })
            .filter(item => item.id)
            .sort((a, b) => b.score - a.score)[0];
          return listing && listing.score > 0 ? listing : null;
        }, 12000, 250);
        if (!listing) throw new Error('anúncio recém-publicado não foi localizado em "Seus anúncios"');
        sessionStorage.setItem(marketplaceEditTaskKey, JSON.stringify({ ...task, listingId: listing.id }));
        location.href = `https://www.facebook.com/marketplace/edit/?listing_id=${encodeURIComponent(listing.id)}`;
        return;
      }
      if (isMarketplaceEditPage()) {
        const field = await CC.waitFor(() => marketplaceField(/descri[cç][aã]o|description/i), 12000, 200);
        if (!field || !await marketplaceType(field, task.description)) throw new Error('campo Descrição não apareceu na edição');
        await CC.sleep(300);
        if (!await marketplaceClickWait(/^salvar$|^save$|^publicar$|^publish$/i, 8000)) {
          throw new Error('campo preenchido, mas botão Salvar não foi encontrado');
        }
        sessionStorage.removeItem(marketplaceEditTaskKey);
        CC.banner(`Marketplace: descrição salva${task.listingId ? ` no anúncio ${task.listingId}` : ''}.`);
      }
    } catch (e) {
      CC.banner(`Marketplace: descrição pendente — ${String(e?.message || e).slice(0, 150)}`);
    }
  };
  const normalizeMarketplaceText = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const marketplaceMenuOptions = () => [...document.querySelectorAll('[role="option"],[role="menuitem"],[role="listbox"] [role="button"],button,[role="button"],a')]
    .filter(marketplaceVisible)
    .map(element => ({ element, text: marketplaceText(element).trim() }))
    .filter(item => item.text && item.text.length <= 100 && !/^(categoria|category|voltar|back|cancelar|cancel)$/i.test(item.text));
  const marketplaceTokens = (value) => normalizeMarketplaceText(value).split(/[^a-z0-9]+/).filter(token => token.length >= 3);
  const marketplaceOptionScore = (text, query) => {
    const option = normalizeMarketplaceText(text);
    const tokens = [...new Set(marketplaceTokens(query))];
    let score = 0;
    for (const token of tokens) {
      if (option.includes(token)) score += token.length >= 6 ? 4 : 2;
    }
    if (/outros|other|diversos|varios|varias/.test(option)) score -= 1;
    return score;
  };
  async function chooseCurrentMarketplaceOption(query, message, preferredText = '') {
    const result = await CC.waitFor(() => {
      const preferred = normalizeMarketplaceText(preferredText).trim();
      if (preferred) {
        const header = [...document.querySelectorAll('[aria-label^="Cabeçalho "]')]
          .filter(marketplaceVisible)
          .map((element) => ({
            element: element.closest('[role="button"]') || element,
            text: String(element.getAttribute('aria-label') || '').replace(/^Cabeçalho\s+/i, '').trim()
          }))
          .find((item) => normalizeMarketplaceText(item.text) === preferred);
        if (header) return header;
      }
      const options = marketplaceMenuOptions();
      if (!options.length) return null;
      return options.sort((a, b) => marketplaceOptionScore(b.text, query) - marketplaceOptionScore(a.text, query) || a.text.length - b.text.length)[0];
    }, 5000, 150);
    if (!result) throw new Error(`Facebook Marketplace: ${message} não encontrada.`);
    const target = result.element.matches('[role="option"],[role="menuitem"],[role="button"]')
      ? result.element
      : (result.element.closest('[role="option"],[role="menuitem"],[role="button"]') || result.element);
    target.scrollIntoView({block: 'center'});
    CC.clickDeep(target);
    await marketplaceStepDelay();
    return result.text;
  }
  async function selectMarketplaceCategory(category, title) {
    if (!await marketplaceFormClickWait(/categoria|category/i)) throw new Error('Facebook Marketplace: campo Categoria não encontrado no formulário.');
    await marketplaceStepDelay(900);
    await chooseCurrentMarketplaceOption(`${category} ${title}`, 'subcategoria', category);
    await marketplaceStepDelay(900);
  };
  async function facebookMarketplace({ text, files, autoPost, marketplaceProduct, marketplaceLocation, marketplaceGroups, marketplaceDelivery }) {
    const product = marketplaceProduct || {};
    const data = product.product_data && typeof product.product_data === 'object' ? product.product_data : product;
    const first = (...values) => values.find((v) => v !== undefined && v !== null && String(v).trim() !== '') || '';
    const title = marketplaceTitle(first(product.title, data.title, 'Produto'));
    const price = first(product.price, data.price, data.currentPrice);
    const category = first(product.category, data.category);
    const affiliateValues = [data.affiliate, data.affiliateUrl, data.affiliateLink, product.affiliate, product.affiliateUrl, product.affiliateLink]
      .filter(Boolean).map(value => String(value).trim()).filter(Boolean);
    const isAffiliateUrl = (url) => /(?:meli\.la|mercadolivre\.com\/sec\/|mercadolivre\.com\.br\/afiliados|shopee\.com\.br\/universal-link)/i.test(url)
      || affiliateValues.some(value => value === url);
    const marketplaceNotice = 'Preços sujeitos a alteração. O frete deve ser calculado no site da loja.';
    const description = `${String(first(data.description, data.details, text, title))
      .replace(/https?:\/\/[^\s<>"']+/gi, (url) => isAffiliateUrl(url.replace(/[),.;]+$/, '')) ? '' : url)
      .replace(/[ \t]{2,}/g, ' ').trim()}\n\n${marketplaceNotice}`;
    if (!files?.length) throw new Error('Facebook Marketplace: adicione pelo menos uma foto do produto.');
    await CC.waitFor(() => location.pathname.startsWith('/marketplace'), 12000);
    if (!await marketplaceClickWait(/criar novo classificado|create new listing/i)) throw new Error('Facebook Marketplace: botão "Criar novo classificado" não encontrado.');
    await CC.sleep(700);
    if (!await marketplaceClickWait(/^item para venda$|item for sale/i)) throw new Error('Facebook Marketplace: opção "Item para venda" não encontrada.');
    await CC.waitFor(() => isMarketplaceCreatePage(), 10000);
    ensureMarketplaceCreatePage();
    await marketplaceStepDelay(1200);
    const input = need(await CC.waitFor(() => [...document.querySelectorAll('input[type="file"]')].find(marketplaceVisible), 10000), 'Facebook Marketplace: campo de fotos não apareceu.');
    CC.attach(input, files.slice(0, 10));
    await marketplaceStepDelay(1300);
    const titleField = marketplaceField(/t[ií]tulo|title/i);
    if (!await marketplaceType(titleField, title)) throw new Error('Facebook Marketplace: campo Título não encontrado.');
    await marketplaceStepDelay(1100);
    const priceField = marketplaceField(/pre[cç]o|price/i);
    if (priceField && price !== '') await marketplaceType(priceField, marketplaceIntegerPrice(price));
    await marketplaceStepDelay(1100);
    await selectMarketplaceCategory(first(product.category, data.category), title);
    if (await marketplaceClickWait(/condi[cç][aã]o|condition/i)) {
      await marketplaceStepDelay(900);
      if (!await marketplaceClickWait(/^novo$|^new$/i)) throw new Error('Facebook Marketplace: opção de condição "Novo" não encontrada.');
      await marketplaceStepDelay(1000);
    }
    let descriptionPending = false;
    const detailsField = await CC.waitFor(() => marketplaceDescriptionField() || marketplaceField(/descri[cç][aã]o|description/i), 12000, 200);
    if (!detailsField || !await marketplaceType(detailsField, description)) {
      descriptionPending = true;
    } else {
      await marketplaceStepDelay(1100);
    }
    const locationValue = marketplaceLocation || 'Seropédica - Rio de Janeiro';
    const locationField = marketplaceField(/localiza[cç][aã]o|location/i);
    if (!await marketplaceType(locationField, locationValue)) throw new Error('Facebook Marketplace: campo de localização não encontrado.');
    await marketplaceStepDelay(1100);
    const locationParts = String(locationValue).split(/\s*[-,]\s*/, 2).filter(Boolean);
    const selectedLocation = locationParts.length >= 2
      ? new RegExp(`^${locationParts[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*,\\s*${locationParts[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
      : marketplaceExactTextRegex(locationValue);
    if (!await marketplaceClickWait(selectedLocation, 8000)) throw new Error('Facebook Marketplace: sugestão de localização não encontrada para validar a cidade.');
    await marketplaceStepDelay(900);
    if (marketplaceDelivery) {
      const controls = [...document.querySelectorAll('input[type="checkbox"],[role="checkbox"]')].filter(marketplaceVisible);
      const controlText = (el) => `${el.getAttribute('aria-label') || ''} ${el.parentElement?.innerText || ''}`.replace(/\s+/g, ' ').trim();
      controls.filter((el) => /retirada|pickup/i.test(controlText(el))).forEach((el) => {
        if ((el.type === 'checkbox' && el.checked) || el.getAttribute('aria-checked') === 'true') btnOf(el).click();
      });
      const delivery = controls.find((el) => /^(entrega|delivery)$|\b(entrega|delivery)\b/i.test(controlText(el)) && !/retirada|pickup/i.test(controlText(el)));
      if (delivery && ((delivery.type === 'checkbox' && !delivery.checked) || delivery.getAttribute('aria-checked') === 'false')) btnOf(delivery).click();
      await marketplaceStepDelay(900);
    }
    if (!await marketplaceClickWait(/^avan[cç]ar$|^next$/i)) throw new Error('Facebook Marketplace: botão Avançar não encontrado.');
    await marketplaceStepDelay(1300);
    const groups = Math.max(0, Math.min(10, Number(marketplaceGroups) || 0));
    if (groups) {
      await marketplaceClickWait(/publicar em mais lugares|post in more places|grupos/i);
      await marketplaceStepDelay(900);
      const checks = [...document.querySelectorAll('input[type="checkbox"],[role="checkbox"]')].filter((el) => marketplaceVisible(el));
      checks.slice(0, groups).forEach((el) => {
        if ((el.type === 'checkbox' && !el.checked) || el.getAttribute('aria-checked') === 'false') btnOf(el).click();
      });
      await marketplaceStepDelay(1000);
    }
    if (!autoPost) return 'Classificado do Marketplace preparado. Revise fotos, dados e grupos antes de publicar.';
    if (!await marketplacePublishWait()) throw new Error('Facebook Marketplace: botão Publicar não encontrado.');
    await CC.sleep(2500);
    if (descriptionPending) {
      sessionStorage.setItem(marketplaceEditTaskKey, JSON.stringify({ title, description }));
      location.href = 'https://www.facebook.com/marketplace/you/selling';
      return 'Classificado publicado; procurando o anúncio em Seus anúncios para preencher a descrição.';
    }
    return 'Classificado do Marketplace enviado. Confira a confirmação do Facebook.';
  }

  async function tiktok({ text, file, files, autoPost, mediaType, scheduledFor, queueManaged }) {
    files = (files && files.length ? files : (file ? [file] : []));
    file = files[0];
    need(file, 'TikTok exige arquivo de mídia.');
    // A extensão usa o tipo real do arquivo como fonte da verdade. Isso evita executar
    // o fluxo de Fotos (e exibir mensagens sobre foto) quando o painel está em Vídeo.
    const actualMediaType = file.type.startsWith('image/') ? 'photo' : file.type.startsWith('video/') ? 'video' : mediaType;
    if (actualMediaType === 'photo' && !file.type.startsWith('image/')) throw new Error('Para TikTok Foto, selecione uma imagem.');
    if (actualMediaType !== 'photo' && !file.type.startsWith('video/')) throw new Error('Para TikTok Vídeo, selecione um vídeo.');
    if (actualMediaType === 'photo') {
      // A rota tab=photo pode renderizar mais de um input (incluindo o de vídeo). Priorizar
      // explicitamente o input que aceita imagens para não enviar a foto ao controle errado.
      const photoTab = CC.findByText('button,[role=tab],[role=button]', /^(Foto|Photos|Photo|Image|Publicar fotos|Upload photos)$/i);
      if (photoTab && !/photo|foto/i.test(location.search)) { photoTab.click(); await CC.sleep(1000); }
    } else {
      // No fluxo de vídeo, o Studio apresenta uma área/botão explícito chamado
      // “Selecionar vídeos”. Clicamos nele antes de procurar o input, pois em alguns
      // layouts o input correto só é montado depois dessa ação.
      const selectVideos = await CC.waitFor(() => {
        const candidates = [...document.querySelectorAll('button,[role="button"],label,div,span')];
        return candidates.find(el => {
          const txt = String(el.innerText || el.textContent || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
          if (!/^(Selecionar vídeos|Selecionar vídeos do computador|Select videos|Select video|Choose videos|Choose video)$/i.test(txt)) return false;
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
        }) || null;
      }, 8000, 250);
      if (selectVideos) {
        const clickable = selectVideos.closest('button,[role="button"],label') || selectVideos;
        CC.click(clickable);
        await CC.sleep(500);
      } else {
        CC.banner('TikTok Vídeo: não encontrei o botão “Selecionar vídeos”; vou tentar localizar o campo de arquivo diretamente.');
      }
    }
    const findPhotoInput = () => {
      const inputs = [...document.querySelectorAll('input[type="file"]')].filter(x => !x.disabled);
      if (actualMediaType === 'photo') return inputs.find(x => /image|jpg|jpeg|png|webp/i.test(x.accept || '')) || inputs.find(x => x.multiple && /image/i.test(x.accept || '')) || null;
      return inputs.find(x => /video/i.test(x.accept || '')) || inputs.find(x => !/image/i.test(x.accept || '') && (!x.accept || /mp4|mov|video/i.test(x.accept))) || null;
    };
    const input = need(await CC.waitFor(findPhotoInput, 20000), actualMediaType === 'photo' ? 'TikTok Studio não apresentou um campo de upload de imagem. Confirme que a aba Foto está aberta e tente novamente.' : 'TikTok Vídeo: cliquei em “Selecionar vídeos”, mas não encontrei o campo de arquivo de vídeo. Confira se a aba Vídeo está aberta e tente novamente.');
    const mediaBeforeUpload = new Map([...document.querySelectorAll('img, video')]
      .map((element) => [element, element.currentSrc || element.src || '']));
    CC.attach(input, files);
    if (actualMediaType === 'photo') {
      CC.banner('TikTok Foto: aguardando o carregamento da prévia...');
    }
    const visible = (el) => {
      if (!el?.isConnected || !el.getClientRects().length || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' &&
        style.visibility !== 'hidden' && style.opacity !== '0';
    };
    const mediaPreviewReady = () => [...document.querySelectorAll(actualMediaType === 'video' ? 'video' : 'img')]
      .some((element) => {
        const src = element.currentSrc || element.src || '';
        if (!visible(element) || !src || mediaBeforeUpload.get(element) === src) return false;
        if (actualMediaType === 'video') {
          return element.readyState >= HTMLMediaElement.HAVE_METADATA &&
            element.videoWidth > 0 && element.videoHeight > 0;
        }
        return element.complete && element.naturalWidth > 0 && element.naturalHeight > 0;
      });
    const waitForTikTokState = (readState, label) => new Promise((resolve, reject) => {
      let settled = false;
      const observedEvents = ['loadedmetadata', 'loadeddata', 'canplay', 'progress', 'error'];
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        observedEvents.forEach((event) => document.removeEventListener(event, inspect, true));
        if (error) reject(error);
        else resolve(value);
      };
      const inspect = () => {
        if (settled) return;
        const failure = [...document.querySelectorAll('[role="alert"], [role="status"], [data-e2e*="error" i], [class*="toast" i]')]
          .find((element) => visible(element) &&
            /algo deu errado|something went wrong|upload failed|falha no upload|não foi possível carregar|couldn't upload/i
              .test(String(element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim()));
        if (failure) {
          finish(new Error(`TikTok informou: ${String(failure.innerText || failure.textContent || '').replace(/\s+/g, ' ').trim()}`));
          return;
        }
        let value;
        try { value = readState(); }
        catch (error) { finish(error); return; }
        if (value) finish(null, value);
      };
      const observer = new MutationObserver(inspect);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['src', 'disabled', 'aria-disabled', 'aria-hidden', 'placeholder', 'contenteditable'],
        characterData: true,
        childList: true,
        subtree: true,
      });
      observedEvents.forEach((event) => document.addEventListener(event, inspect, true));
      inspect();
      if (!settled) CC.banner(`TikTok: aguardando ${label}; o fluxo continuará quando a plataforma indicar que está pronto.`);
    });
    await waitForTikTokState(mediaPreviewReady, `a prévia ${actualMediaType === 'video' ? 'do vídeo' : 'da imagem'} estar carregada`);
    const findCaption = () => {
      const selectors = [
        '.public-DraftEditor-content[contenteditable="true"]',
        'textarea[placeholder*="description" i]',
        'textarea[placeholder*="descri" i]',
        'textarea[aria-label*="description" i]',
        'textarea[aria-label*="descri" i]',
        'textarea[data-placeholder*="description" i]',
        'textarea[data-placeholder*="descri" i]',
        '[contenteditable="true"][data-placeholder*="description" i]',
        '[contenteditable="true"][data-placeholder*="descri" i]',
        '[contenteditable="true"][aria-label*="caption" i]',
        '[contenteditable="true"][aria-label*="legenda" i]',
        '[contenteditable="true"][aria-label*="description" i]',
        '[contenteditable="true"][aria-label*="descri" i]',
        'textarea[placeholder*="caption" i]',
        'textarea[placeholder*="legenda" i]',
        'textarea[placeholder*="describe" i]',
      ];
      for (const selector of selectors) {
        const el = [...document.querySelectorAll(selector)].find((candidate) =>
          visible(candidate) && !candidate.disabled && candidate.getAttribute('aria-disabled') !== 'true');
        if (el) return el;
      }
      return null;
    };
    const ed = await waitForTikTokState(findCaption, 'a caixa de descrição ficar visível e habilitada');
    await CC.waitFor(() => ed.isConnected && findCaption() === ed, 2000, 250);
    await CC.sleep(350);
    const caption = String(text || '').trim();
    const clearCaption = () => {
      ed.focus();
      if (ed.isContentEditable) {
        const range = document.createRange();
        range.selectNodeContents(ed);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand('delete');
      } else {
        CC.setText(ed, '');
      }
      return String(ed.innerText || ed.value || ed.textContent || '').trim() === '';
    };
    if (actualMediaType === 'video' && !clearCaption()) {
      throw new Error('TikTok Vídeo: não consegui remover o nome automático do arquivo. O texto não foi inserido para evitar legenda incorreta; limpe o campo manualmente.');
    }
    if (actualMediaType === 'video' && caption) await CC.sleep(250);
    CC.banner(actualMediaType === 'photo' ? 'TikTok Foto: descrição pronta; preenchendo uma vez e validando...' : 'TikTok Vídeo: nome do arquivo removido; preenchendo a descrição...');
    if (ed.isContentEditable) {
      if (String(ed.innerText || ed.textContent || '').trim()) {
        throw new Error('TikTok: o campo de descrição não ficou vazio antes da inserção. Parei para evitar misturar textos; revise o campo manualmente.');
      }
      const range = document.createRange();
      range.selectNodeContents(ed);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      if (caption) document.execCommand('insertText', false, caption);
    } else {
      CC.setText(ed, caption);
    }
    await CC.sleep(900);
    const entered = String(ed.innerText || ed.value || ed.textContent || '').trim();
    const probe = caption.slice(0, 24);
    const pageError = [...document.querySelectorAll('[role="alert"], [role="status"], [data-e2e*="error" i], [class*="toast" i]')]
      .find((element) => visible(element) &&
        /algo deu errado|something went wrong|upload failed|falha no upload|não foi possível carregar|couldn't upload/i
          .test(String(element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim()));
    if (pageError) {
      throw new Error(`TikTok informou um erro ao preencher a descrição: ${String(pageError.innerText || pageError.textContent || '').replace(/\s+/g, ' ').trim()}. O post ficou para revisão manual.`);
    }
    if (probe && !entered.includes(probe)) {
      throw new Error('TikTok: encontrei a caixa de legenda, mas o texto não apareceu após a inserção automática. A caixa pode não aceitar colagem automatizada.');
    }
    CC.banner(actualMediaType === 'photo' ? 'TikTok Foto: legenda inserida e verificada.' : 'TikTok Vídeo: legenda inserida e verificada.');
    // Só abre o seletor de som depois que a foto terminou de carregar e a legenda foi preenchida.
    // O seletor de música é específico do fluxo de fotos; vídeos seguem sem música automática.
    if (actualMediaType === 'photo') {
      await CC.sleep(1200);
      const addSound = CC.findByText('button,[role="button"],div[role="button"]', /^(Adicionar som|Add sound|Adicionar música|Add music)$/i);
      if (addSound) {
        addSound.click(); await CC.sleep(900);
        const search = await CC.waitFor(() => {
          const isVisible = el => !!el?.getClientRects?.().length && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
          const fieldSelector = 'input:not([type="file"]):not([type="hidden"]),textarea,[contenteditable="true"],[role="combobox"]';
          const fieldLabel = el => [el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('data-placeholder'), el.getAttribute('title'), el.getAttribute('name')].join(' ');
          const badField = el => /caption|legenda|comentário|comment|endereço|address|url|website/i.test(fieldLabel(el));
          // IMPORTANTE: a busca deve estar dentro do painel flutuante que abriu ao clicar
          // em “Adicionar som”. Nunca usar um campo global da página como alternativa.
          const panelSelector = '[role="dialog"],[aria-modal="true"],[role="listbox"],[class*="modal" i],[class*="drawer" i],[class*="popup" i],[class*="overlay" i],[class*="sound" i],[class*="music" i]';
          const panels = [...document.querySelectorAll(panelSelector)].filter(isVisible).map(el => {
            const r = el.getBoundingClientRect();
            const area = r.width * r.height;
            const centered = r.left < innerWidth * 0.8 && r.right > innerWidth * 0.2 && r.top < innerHeight * 0.85 && r.bottom > innerHeight * 0.15;
            return {el, area, centered};
          }).filter(x => x.centered && x.area > 18000).sort((a,b) => a.area - b.area);
          // Primeiro, procura campos com rótulo de pesquisa dentro dos painéis centrais.
          for (const panel of panels) {
            const found = [...panel.el.querySelectorAll(fieldSelector)].filter(isVisible).find(el => !badField(el) && /pesquisar|search|buscar|música|musica|sound/i.test(fieldLabel(el)));
            if (found) return found;
          }
          // Alguns layouts não rotulam o input: só aceita campo de texto dentro de um
          // painel central grande, excluindo campos de legenda e campos fora do modal.
          for (const panel of panels) {
            const found = [...panel.el.querySelectorAll(fieldSelector)].filter(isVisible).find(el => {
              if (badField(el)) return false;
              const r = el.getBoundingClientRect();
              return r.width > 100 && r.height > 15 && !el.matches('input[type="checkbox"],input[type="radio"]');
            });
            if (found) return found;
          }
          return null;
        }, 10000, 250);
        if (search) {
          // Digita a busca em etapas para que campos controlados pelo React atualizem a cada caractere.
          const query = 'lofi';
          search.click(); search.focus();
          if (search.isContentEditable || search.getAttribute('contenteditable') === 'true') {
            search.textContent = '';
            search.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null }));
            for (const char of query) {
              document.execCommand('insertText', false, char);
              search.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: char }));
              await CC.sleep(90);
            }
          } else {
            const proto = search.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(search, ''); else search.value = '';
            search.dispatchEvent(new Event('input', { bubbles: true }));
            await CC.sleep(120);
            let typed = '';
            for (const char of query) {
              typed += char;
              if (setter) setter.call(search, typed); else search.value = typed;
              search.dispatchEvent(new KeyboardEvent('keydown', { key: char, bubbles: true }));
              search.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: char }));
              search.dispatchEvent(new KeyboardEvent('keyup', { key: char, bubbles: true }));
              await CC.sleep(100);
            }
            search.dispatchEvent(new Event('change', { bubbles: true }));
          }
          // Envia a pesquisa com Enter, como na interface do TikTok Studio.
          search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          search.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          search.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          await CC.sleep(1800);
          const visible = el => !!el?.getClientRects?.().length && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
          // Restringe a busca de resultados ao painel flutuante de som.
          const panelSelector = '[role="dialog"],[aria-modal="true"],[role="listbox"],[class*="modal" i],[class*="drawer" i],[class*="popup" i],[class*="overlay" i],[class*="sound" i],[class*="music" i]';
          const panels = [...document.querySelectorAll(panelSelector)].filter(visible).map(el => {
            const r = el.getBoundingClientRect(); return {el, area:r.width*r.height, centered:r.left < innerWidth*.8 && r.right > innerWidth*.2 && r.top < innerHeight*.85 && r.bottom > innerHeight*.15};
          }).filter(x => x.centered && x.area > 18000).sort((a,b) => a.area-b.area);
          // Os botões “Use” ficam ao lado de cada faixa; o título da faixa nem sempre
          // contém “lofi”. Portanto, após pesquisar lofi e pressionar Enter, sorteamos
          // diretamente entre os botões Use/Usar visíveis dentro dos painéis centrais,
          // sem exigir que o texto da linha contenha a palavra lofi.
          const fallbackPanel = search.closest('[role="dialog"],[aria-modal="true"],[class*="modal" i],[class*="popup" i],[class*="sound" i],[class*="music" i]');
          const scopes = [...new Set([...panels.map(x => x.el), ...(fallbackPanel ? [fallbackPanel] : [])])];
          const isUseButton = btn => {
            const txt = String(btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
            const aria = String(btn.getAttribute('aria-label') || btn.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
            return /^(use|usar)$/i.test(txt) || /^(use|usar)$/i.test(aria);
          };
          const candidates = [...new Set(scopes.flatMap(scope => [...scope.querySelectorAll('button,[role="button"],div[role="button"]')]))]
            .filter(btn => visible(btn) && isUseButton(btn) && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true');
          if (candidates.length) {
            const chosen = candidates[Math.floor(Math.random() * candidates.length)];
            chosen.scrollIntoView({ block: 'center', inline: 'nearest' });
            await CC.sleep(150);
            chosen.click();
            await CC.sleep(900);
            CC.banner('TikTok Foto: pesquisou lofi, pressionou Enter e clicou aleatoriamente em um dos botões Use/Usar ao lado das faixas.');
          } else {
            CC.banner('TikTok Foto: pesquisa enviada com Enter, mas não encontrei botões Use/Usar visíveis dentro do painel de som. Confira se os resultados carregaram.');
          }
        } else CC.banner('TikTok Foto: painel de som aberto, mas a busca não apareceu; selecione manualmente uma faixa instrumental neutra.');
      } else CC.banner('TikTok Foto: não encontrei o seletor de som; confira se esta tela permite adicionar música.');
    }
    if (queueManaged && scheduledFor && Date.parse(scheduledFor) > Date.now() + 60_000) {
      await scheduleTikTokPost(document, scheduledFor);
    }
    if (autoPost) {
      const post = await waitForTikTokState(() => [...document.querySelectorAll('button,[role="button"]')]
        .find((button) => visible(button) &&
          /^(Publicar|Postar|Post|Publish)$/i.test(String(button.innerText || button.getAttribute('aria-label') || '').trim()) &&
          !button.disabled && button.getAttribute('aria-disabled') !== 'true') || null,
      'o botão de postagem ficar habilitado');
      const publishPath = location.pathname;
      const previousStatuses = captureStatuses();
      post.click();
      await waitForSubmission('TikTok', () =>
        location.pathname !== publishPath ||
        hasSuccessStatus(/vídeo (?:foi )?(?:publicado|enviado)|video (?:was )?(?:posted|published|uploaded)|upload complete|processing your video/i, previousStatuses)
      );
      return 'TikTok confirmou o envio da publicação.';
    }
    return 'Legenda preenchida. Aguarde o upload terminar e clique em Publicar.';
  }

  const socialDateParts = (timestamp) => {
    const date = new Date(timestamp);
    const dateIso = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
    const time = `${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`;
    return { date, dateIso, time, dateLocal: date.toLocaleDateString('pt-BR') };
  };
  async function fillVisibleScheduleFields(root, timestamp, platform) {
    const { date, dateIso, time, dateLocal } = socialDateParts(timestamp);
    const controls = [...root.querySelectorAll('input:not([type="hidden"]),[role="spinbutton"]')]
      .filter((element) => element.getClientRects().length && !element.disabled);
    const labelOf = (element) => normalizeSocialLabel(`${element.getAttribute('aria-label') || ''} ${element.getAttribute('placeholder') || ''} ${element.closest('label')?.innerText || ''}`);
    const dateField = controls.find((element) => element.type === 'date' || /date|data/.test(labelOf(element)) || (/\d{1,2}.*\d{4}/.test(element.value) && element.getAttribute('role') !== 'spinbutton'));
    const timeField = controls.find((element) => element.type === 'time' || /time|hor|hours|minutes|minutos/.test(labelOf(element)) || (/^\d{1,2}:\d{2}$/.test(element.value)));
    const hourField = controls.find((element) => /hours|hora/.test(labelOf(element)));
    const minuteField = controls.find((element) => /minutes|minuto/.test(labelOf(element)));
    if (dateField) {
      const dateValue = dateField.type === 'date' ? dateIso : `${date.getDate()} de ${['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][date.getMonth()]} de ${date.getFullYear()}`;
      setControlledValue(dateField, dateValue);
      if (String(dateField.value) !== dateValue && dateField.type !== 'date') setControlledValue(dateField, dateLocal);
    }
    if (timeField && timeField !== hourField && timeField !== minuteField) setControlledValue(timeField, time);
    if (hourField) setControlledValue(hourField, String(date.getHours()).padStart(2, '0'));
    if (minuteField) setControlledValue(minuteField, String(date.getMinutes()).padStart(2, '0'));
    await CC.sleep(250);
    const dateConfirmed = Boolean(dateField && (dateField.value === dateIso || dateField.value === dateLocal || normalizeSocialLabel(dateField.value).includes(normalizeSocialLabel(dateLocal)) || String(dateField.value).includes(String(date.getDate()))));
    const timeConfirmed = Boolean((timeField && timeField.value === time) || (hourField && minuteField && Number(hourField.value) === date.getHours() && Number(minuteField.value) === date.getMinutes()));
    if (!dateConfirmed || !timeConfirmed) throw new Error(`${platform} did not confirm both the requested date and time; the post was not submitted.`);
  }
  async function scheduleTikTokPost(root, scheduledFor) {
    const timestamp = Date.parse(String(scheduledFor || ''));
    if (!Number.isFinite(timestamp) || timestamp <= Date.now()) throw new Error('TikTok scheduling time has expired.');
    const radio = root.querySelector('input[name="postSchedule"][value="schedule"]');
    need(radio, 'TikTok did not show the schedule option.');
    if (!radio.checked) {
      const label = root.querySelector(`label[for="${CSS.escape(radio.id)}"]`) || radio.closest('label');
      need(label, 'TikTok schedule option has no clickable label.');
      CC.clickDeep(label);
    }
    need(await CC.waitFor(() => radio.checked, 5000), 'TikTok did not switch to scheduled publication.');
    await fillVisibleScheduleFields(root, timestamp, 'TikTok');
    const submit = [...root.querySelectorAll('button,[role="button"]')].find((element) =>
      /^(programar|schedule)$/i.test(normalizeSocialLabel(element.innerText || element.getAttribute('aria-label'))));
    need(submit, 'TikTok did not show the schedule button.');
    const previous = captureStatuses();
    CC.clickDeep(submit);
    await waitForSubmission('TikTok', () => hasSuccessStatus(/programad|scheduled/i, previous));
    return 'TikTok confirmed the post schedule.';
  }

  async function youtube({ text, file, title, autoPost, mediaType, scheduledFor, queueManaged }) {
    need(file, 'YouTube exige vídeo.');
    if (mediaType === 'photo' || !file.type.startsWith('video/')) throw new Error('YouTube aceita vídeo neste fluxo. Selecione Vídeo no painel.');

    const clickText = async (regex, timeout = 12000, selector = 'button,[role="button"],ytcp-button') => {
      const el = await CC.waitFor(() => {
        const found = CC.findByText(selector, regex);
        return found && !found.disabled && found.getAttribute('aria-disabled') !== 'true' ? found : null;
      }, timeout);
      if (!el) return false;
      (el.closest('ytcp-button,button,[role="button"]') || el).click();
      await CC.sleep(900);
      return true;
    };
    const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR');
    const clickOptionByText = async (pattern, timeout = 7000) => {
      const option = await CC.waitFor(() => {
        const selectors = [
          'tp-yt-paper-radio-button', 'tp-yt-paper-checkbox', 'ytcp-radio-button',
          'ytcp-checkbox-lit', '[role="radio"]', '[role="checkbox"]', 'label',
          'button', '[role="button"]', '.label', '#label', 'span', 'div'
        ].join(',');
        const nodes = [...document.querySelectorAll(selectors)];
        // Prefer the smallest visible text node/label matching the option, then click its control wrapper.
        const match = nodes.find(e => {
          const txt = normalize(e.innerText || e.textContent);
          return txt && pattern.test(txt) && e.getClientRects().length && txt.length < 180;
        });
        if (!match) return null;
        return match.closest('tp-yt-paper-radio-button,tp-yt-paper-checkbox,ytcp-radio-button,ytcp-checkbox-lit,[role="radio"],[role="checkbox"],label,button,[role="button"]') || match;
      }, timeout);
      if (!option) return false;
      option.scrollIntoView({block:'center', inline:'nearest'});
      await CC.sleep(250);
      option.click();
      await CC.sleep(650);
      return true;
    };
    const clickAudience = async () => {
      // O Studio costuma renderizar esta escolha como radio buttons mutuamente exclusivos.
      // Primeiro tenta o ID estável do controle; depois procura o rótulo exato usado na tela.
      const isSelected = (el) => !!el && (
        el.getAttribute('aria-checked') === 'true' ||
        el.getAttribute('aria-pressed') === 'true' ||
        el.hasAttribute('checked') ||
        el.getAttribute('checked') === 'true' ||
        el.matches(':checked') ||
        /(checked|selected|active)/i.test(String(el.className || ''))
      );
      const directSelectors = [
        '#not-made-for-kids-radio-button',
        '[name="made-for-kids"][value="false"]',
        'tp-yt-paper-radio-button[name="not-made-for-kids"]',
        '[data-testid*="not-made-for-kids" i]'
      ];
      let control = directSelectors.map(sel => document.querySelector(sel)).find(Boolean);
      if (control && control.getClientRects().length) {
        control.scrollIntoView({block:'center', inline:'nearest'});
        if (!isSelected(control)) control.click();
        await CC.sleep(350);
        // Confirmou que a opção Não ficou selecionada? Se não, tenta o input/label interno.
        if (isSelected(control) || control.getAttribute('aria-checked') === 'true') return true;
        const inner = control.querySelector('input,[role="radio"],tp-yt-paper-radio-button,ytcp-radio-button');
        if (inner && !isSelected(inner)) inner.click();
        await CC.sleep(350);
        if (isSelected(control) || isSelected(inner)) return true;
      }
      const pattern = /não\s*(?:,\s*)?(?:não\s+)?é conteúdo para crianças|not made for kids|no,?\s*it'?s not made for kids/i;
      const clicked = await clickOptionByText(pattern, 5000);
      if (!clicked) return false;
      // O clique no rótulo costuma alternar o radio. Verifica a opção diretamente sempre que possível.
      await CC.sleep(350);
      control = directSelectors.map(sel => document.querySelector(sel)).find(Boolean);
      if (control && isSelected(control)) return true;
      const labels = [...document.querySelectorAll('label,[role="radio"],tp-yt-paper-radio-button,ytcp-radio-button')];
      const target = labels.find(el => pattern.test(normalize(el.innerText || el.textContent)) && el.getClientRects().length);
      return !!clicked || !!target;
    };
    const setPublic = async () => clickOptionByText(/^público$|^public$/i, 8000);

    const create = need(await CC.waitFor(() => document.querySelector('#create-icon,[aria-label*="Criar" i],[aria-label*="Create" i]'), 15000), 'Botão Criar do YouTube Studio não encontrado. Abra o YouTube Studio na conta correta.');
    create.click();
    await CC.sleep(500);
    // Abrir explicitamente Criar > Enviar vídeos (não depender do índice #text-item-0).
    const uploadMenu = await CC.waitFor(() => CC.findByText('button,[role="button"],tp-yt-paper-item,[role="menuitem"],ytcp-text-menu', /^(Enviar vídeos|Upload videos|Upload video)$/i), 7000);
    if (uploadMenu) { (uploadMenu.closest('tp-yt-paper-item,[role="menuitem"],button,[role="button"]') || uploadMenu).click(); await CC.sleep(700); }
    const input = need(await CC.waitFor(() => document.querySelector('ytcp-uploads-file-picker input[type="file"],input[type="file"]'), 15000), 'Upload do YouTube não apareceu após clicar em “Enviar vídeos”. Abra Criar > Enviar vídeos manualmente e tente novamente.');
    CC.attach(input, file);

    const t = need(await CC.waitFor(() => document.querySelector('#title-textarea #textbox, #title-textarea textarea'), 30000), 'Campo de título não apareceu.');
    const firstLine = (title || text.split('\n')[0] || file.name).slice(0, 100);
    CC.setText(t, firstLine);
    const d = await CC.waitFor(() => document.querySelector('#description-textarea #textbox, #description-textarea textarea'), 5000);
    if (d) CC.setText(d, text);

    // Etapa 1: definir explicitamente que não é conteúdo para crianças, e avançar.
    const audienceSet = await clickAudience();
    if (!audienceSet) throw new Error('YouTube: não encontrei a opção “Não, não é conteúdo para crianças”. Selecione-a manualmente e tente novamente.');
    if (!await clickText(/^(Avançar|Next)$/i)) throw new Error('YouTube: não encontrei Avançar após os detalhes do vídeo. Confira o Studio e tente novamente.');

    // Etapa 2 (Elementos) e etapa 3 (Verificações): avançar sem alterar configurações.
    if (!await clickText(/^(Avançar|Next)$/i)) throw new Error('YouTube: não encontrei Avançar na etapa Elementos do vídeo.');
    await CC.sleep(1200);
    if (!await clickText(/^(Avançar|Next)$/i)) throw new Error('YouTube: não encontrei Avançar na etapa Verificações.');

    // Etapa 4: marcar Público e, quando a publicação automática estiver habilitada, salvar/concluir.
    await CC.sleep(900);
    const queueScheduled = queueManaged && scheduledFor && Date.parse(scheduledFor) > Date.now() + 60_000;
    if (queueScheduled) {
      const scheduledOption = await clickOptionByText(/^programar$|^schedule$/i, 8000);
      if (!scheduledOption) throw new Error('YouTube did not show its Schedule option.');
      await fillVisibleScheduleFields(document, Date.parse(scheduledFor), 'YouTube');
    } else {
      const publicSet = await setPublic();
      if (!publicSet) throw new Error('YouTube did not confirm Public visibility.');
    }
    await CC.sleep(700);
    if (!autoPost && !queueManaged) return 'Video is prepared for manual review.';

    const previousStatuses = captureStatuses();
    const finalAction = queueScheduled ? /^(Programar|Schedule)$/i : /^(Salvar|Save|Publicar|Publish)$/i;
    if (!await clickText(finalAction, 12000, 'button,[role="button"],ytcp-button')) throw new Error('YouTube did not show the final save or schedule button.');
    const uploadDialog = document.querySelector('ytcp-uploads-dialog') || document.querySelector('[role="dialog"]');
    const uploadComplete = await CC.waitFor(() => {
      const done = CC.findByText('button,[role="button"],ytcp-button', /^(Concluído|Concluido|Done|Fechar|Close)$/i);
      if (done && (!uploadDialog || uploadDialog.contains(done))) return done;
      if (hasSuccessStatus(/upload complete|envio (?:foi )?(?:concluído|concluido|completo)|vídeo enviado|video uploaded/i, previousStatuses)) return true;
      return null;
    }, 10 * 60 * 1000, 1000);
    need(uploadComplete, 'YouTube: o envio não foi confirmado em até 10 minutos. Verifique o status no Studio antes de tentar novamente.');
    if (uploadComplete !== true) {
      (uploadComplete.closest('ytcp-button,button,[role="button"]') || uploadComplete).click();
    }
    await waitForSubmission('YouTube', () =>
      (uploadDialog ? !uploadDialog.isConnected : false) ||
      hasSuccessStatus(/upload complete|envio (?:foi )?(?:concluído|concluido|completo)|vídeo enviado|video uploaded/i, previousStatuses)
    );
    return 'YouTube confirmou a conclusão do envio.';
  }

  const queueVisible = (element) => !!element?.isConnected && !!element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none';
  const queueText = (element) => normalizeSocialLabel(element?.innerText || element?.textContent || element?.getAttribute('aria-label') || '');
  const queueClickText = async (scope, pattern, timeout = 8000) => {
    const element = await CC.waitFor(() => [...scope.querySelectorAll('button,[role="button"],[role="menuitem"],label')]
      .find((item) => queueVisible(item) && pattern.test(queueText(item))) || null, timeout);
    if (!element) return null;
    CC.clickDeep(element);
    return element;
  };
  async function facebookBulkVideoQueue(items) {
    const dialog = await CC.waitFor(() => [...document.querySelectorAll('[role="dialog"]')].find((element) => queueVisible(element) && (/carregar itens em massa|bulk upload|adicionar mais v[i?]deos/i.test(queueText(element)) || [...element.querySelectorAll('input[type="file"]')].some((input) => /video/i.test(input.accept || '')))) || null, 20000);
    need(dialog, 'Facebook bulk video editor did not open.');
    let input = await CC.waitFor(() => [...dialog.querySelectorAll('input[type="file"]')].find((element) => /video/i.test(element.accept || '')) || null, 8000);
    if (!input) {
      const openUpload = await queueClickText(dialog, /carregar itens em massa|adicionar mais v[i?]deos|add more videos|bulk upload/i, 5000);
      need(openUpload, 'Facebook bulk video upload control was not found.');
      input = await CC.waitFor(() => [...dialog.querySelectorAll('input[type="file"]')].find((element) => /video/i.test(element.accept || '')) || null, 8000);
    }
    need(input, 'Facebook bulk video file input was not found.');
    const files = items.map((item) => item.file);
    CC.attach(input, files);
    const captions = await CC.waitFor(() => {
      const found = [...dialog.querySelectorAll('[role="textbox"][contenteditable="true"]')].filter(queueVisible);
      return found.length >= items.length ? found.slice(0, items.length) : null;
    }, 90000, 500);
    need(captions, 'Facebook did not create an edit row for every uploaded video.');
    for (const [index, item] of items.entries()) {
      setSocialCaption(captions[index], item.text);
      const probe = String(item.text || '').trim().slice(0, 16);
      need(!probe || await CC.waitFor(() => String(captions[index].innerText || '').includes(probe), 5000), `Facebook did not confirm the caption for ${item.id}.`);
    }
    const scheduleRows = [...dialog.querySelectorAll('label[role="combobox"]')];
    for (const [index, item] of items.entries()) {
      const time = Date.parse(String(item.scheduledFor || ''));
      if (!Number.isFinite(time) || time <= Date.now() + 60_000) continue;
      const row = scheduleRows[index];
      need(row, `Facebook did not show scheduling controls for ${item.id}.`);
      CC.clickDeep(row);
      const option = await queueClickText(document, /^(programar|agendar|schedule)$/);
      need(option, `Facebook did not offer scheduling for ${item.id}.`);
      await fillVisibleScheduleFields(document, time, 'Facebook');
      const apply = await queueClickText(document, /^(aplicar|apply|confirmar|done)$/);
      need(apply, `Facebook did not show Apply for ${item.id}.`);
    }
    const save = await queueClickText(dialog, /^(salvar|save)$/);
    need(save, 'Facebook bulk video Save button was not found.');
    const completed = await CC.waitFor(() => !dialog.isConnected || !dialog.getClientRects().length || /salvo|programado|saved|scheduled/i.test(queueText(dialog)), 30000);
    need(completed, 'Facebook did not confirm saving the bulk video posts.');
    return items.map((item) => ({ id: item.id, success: true, message: 'Facebook saved the video post.' }));
  }

  async function tiktokVideoQueue(items) {
    const files = items.map((item) => item.file);
    const input = need(await CC.waitFor(() => [...document.querySelectorAll('input[type="file"]')]
      .find((element) => /video/i.test(element.accept || '') && element.multiple) || null, 15000), 'TikTok video multi-upload input was not found.');
    CC.attach(input, files);
    const captions = await CC.waitFor(() => {
      const found = [...document.querySelectorAll('[role="combobox"][contenteditable="true"]')].filter(queueVisible);
      return found.length >= items.length ? found.slice(0, items.length) : null;
    }, 120000, 500);
    need(captions, 'TikTok did not finish loading one edit row per video.');
    for (const [index, item] of items.entries()) {
      setSocialCaption(captions[index], item.text);
      const probe = String(item.text || '').trim().slice(0, 16);
      need(!probe || await CC.waitFor(() => String(captions[index].innerText || '').includes(probe), 5000), `TikTok did not confirm the caption for ${item.id}.`);
      const time = Date.parse(String(item.scheduledFor || ''));
      if (!Number.isFinite(time) || time <= Date.now() + 60_000) continue;
      let row = captions[index];
      for (let hop = 0; hop < 10 && row; hop += 1) {
        if ([...row.querySelectorAll('button,[role="button"]')].some((button) => /^(publicar agora|post now)$/i.test(queueText(button)))) break;
        row = row.parentElement;
      }
      const nowButton = [...(row || document).querySelectorAll('button,[role="button"]')].find((element) => queueVisible(element) && /^(publicar agora|post now)$/i.test(queueText(element)));
      need(nowButton, `TikTok schedule menu was not found for ${item.id}.`);
      CC.clickDeep(nowButton);
      const scheduleOption = await queueClickText(document, /^(programar|schedule)$/);
      need(scheduleOption, `TikTok schedule option was not found for ${item.id}.`);
      await fillVisibleScheduleFields(document, time, 'TikTok');
      const apply = await queueClickText(document, /^(aplicar|apply|confirmar|done)$/);
      need(apply, `TikTok did not show Apply for ${item.id}.`);
    }
    const submit = need(await CC.waitFor(() => [...document.querySelectorAll('button[data-e2e="post_video_button"]')].find(queueVisible) || null, 15000), 'TikTok final video button was not found.');
    const before = captureStatuses();
    CC.clickDeep(submit);
    await waitForSubmission('TikTok', () => hasSuccessStatus(/publicado|programado|postado|published|scheduled|posted/i, before));
    return items.map((item) => ({ id: item.id, success: true, message: 'TikTok saved the video post.' }));
  }

  async function processQueueItem(network, mediaType, item) {
    const time = Date.parse(String(item.scheduledFor || ''));
    const scheduled = Number.isFinite(time) && time > Date.now() + 60_000;
    const autoPost = !scheduled;
    const args = { text: item.text, title: item.title, file: item.file, files: [item.file], mediaType, autoPost, queueManaged: true, scheduledFor: item.scheduledFor };
    if (network === 'facebook') return facebook(args);
    if (network === 'instagram') return instagram(args);
    if (network === 'tiktok') return tiktok(args);
    if (network === 'youtube') return youtube(args);
    throw new Error(`Queue network not supported: ${network}`);
  }

  const RUN = {
    'www.instagram.com': instagram,
    'www.facebook.com': facebook,
    'www.tiktok.com': tiktok,
    'studio.youtube.com': youtube,
  };

  CC.handlers.POST_QUEUE = async ({ network, mediaType, items: queueItems }) => {
    const supported = ['facebook', 'instagram', 'tiktok', 'youtube'];
    need(supported.includes(network), `Queue network not supported: ${network}`);
    need(Array.isArray(queueItems) && queueItems.length > 0, 'Queue batch is empty.');
    const items = queueItems.map((item) => {
      const file = CC.files[item.fileId];
      need(file, `Media for queue item ${item.id} did not reach the publishing tab.`);
      return { ...item, file };
    });
    let results;
    if (network === 'facebook' && mediaType === 'video') results = await facebookBulkVideoQueue(items);
    else if (network === 'tiktok' && mediaType === 'video') results = await tiktokVideoQueue(items);
    else if (network === 'youtube' && mediaType === 'video') {
      results = [];
      for (const item of items) {
        try { await processQueueItem(network, mediaType, item); results.push({ id: item.id, success: true }); }
        catch (error) { results.push({ id: item.id, success: false, error: String(error?.message || error) }); break; }
      }
    } else {
      results = [];
      for (const item of items) {
        try { await processQueueItem(network, mediaType, item); results.push({ id: item.id, success: true }); }
        catch (error) { results.push({ id: item.id, success: false, error: String(error?.message || error) }); break; }
      }
    }
    return { ok: true, results };
  };
  CC.handlers.POST_FILL = async ({ fileId, fileIds, text, title, autoPost, mediaType, destination, marketplaceProduct, marketplaceLocation, marketplaceGroups, marketplaceDelivery }) => {
    const fn = host === 'www.facebook.com' && destination === 'marketplace' ? facebookMarketplace : need(RUN[host], 'Rede não suportada: ' + host);
    const ids = (Array.isArray(fileIds) && fileIds.length ? fileIds : (fileId ? [fileId] : []));
    const files = ids.map(id => CC.files[id]).filter(Boolean);
    if (ids.length && files.length !== ids.length) throw new Error('Uma ou mais fotos não chegaram completas à aba.');
    const file = files[0] || null;
    const receivedTextLength = String(text || '').length;
    // Hashtags are plain text while composing; the platforms make them clickable after publishing.
    // Normalize accidental missing spaces between a word and a hashtag without altering hashtag spelling.
    const postText = String(text || '').replace(/([^\s#])(#\w)/gu, '$1 $2');
    const msg = await fn({ text: postText, file, files, title, autoPost: !!autoPost, mediaType: mediaType || (file?.type?.startsWith('image/') ? 'photo' : 'video'), marketplaceProduct, marketplaceLocation, marketplaceGroups, marketplaceDelivery });
    CC.banner('Centro de Comando: ' + msg);
    return {
      ok: true,
      msg,
      fileCount: files.length,
      files: files.map(({ name, size, type }) => ({ name, size, type })),
      textLength: receivedTextLength,
    };
  };
  window.__CC_social_version = SOCIAL_VERSION;
  if (host === 'www.facebook.com') setTimeout(() => { void resumeMarketplaceEditTask(); }, 0);
})();
