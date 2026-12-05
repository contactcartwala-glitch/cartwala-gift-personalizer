(() => {
  const designs = window.CartwalaSpiralDesigns;
  const {draw, arrange} = window.CartwalaSpiralRender;
  const {jpeg300, pdf} = window.CartwalaSpiralPrint;
  const prices = {10:[199,299,399],20:[349,499,699],30:[499,699,999],40:[649,899,1299]};
  const sizes = {'4×6':[4,6], '6×9':[6,9], '8×12':[8,12]};
  const maxFile = 20 * 1024 * 1024;
  const maxOriginals = 180 * 1024 * 1024;
  const extension = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic'};
  const pad = (n) => String(n).padStart(3, '0');
  const pageName = (index, pages) => index === 0 ? 'Front cover' : index === pages + 1 ? 'Back cover' : `Page ${index}`;
  const filePage = (index, pages) => `${pad(index)}-${index === 0 ? 'front-cover' : index === pages + 1 ? 'back-cover' : 'page'}.jpg`;
  const yieldFrame = () => new Promise((resolve) => setTimeout(resolve, 0));

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function loadImage(url, crossOrigin = false) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      if (crossOrigin) image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('The selected image could not be opened.'));
      image.src = url;
    });
  }

  async function photoType(file) {
    const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    const tag = (start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
    if ([137,80,78,71,13,10,26,10].every((byte, i) => byte === bytes[i])) return 'image/png';
    if (tag(0,4) === 'RIFF' && tag(8,4) === 'WEBP') return 'image/webp';
    if (tag(4,4) === 'ftyp') {
      for (let i = 8; i + 4 <= bytes.length; i += 4) {
        if (['heic','heix','hevc','hevx'].includes(tag(i,4))) return 'image/heic';
      }
    }
    throw new Error('Choose a JPG, PNG, WebP or iPhone HEIC photo.');
  }

  let heicDecoder;
  function heicToJpg(file) {
    heicDecoder ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js';
      script.crossOrigin = 'anonymous';
      script.integrity = 'sha384-f0j56i/85T2+bZ9Y5sSaw7lvxHImEr3LuncAm2tNkfvJdhfcNBPj7ES//QWvXCYC';
      const fail = () => {
        script.remove();
        reject(new Error('The HEIC converter could not load. Retry or export the photo as JPG.'));
      };
      const timeout = setTimeout(fail, 12000);
      script.onload = () => {
        clearTimeout(timeout);
        if (typeof window.HeicTo === 'function') resolve(window.HeicTo);
        else fail();
      };
      script.onerror = () => { clearTimeout(timeout); fail(); };
      document.head.append(script);
    }).catch((error) => { heicDecoder = null; throw error; });
    return heicDecoder.then((convert) => convert({blob:file, type:'image/jpeg', quality:.94}));
  }

  async function openPhoto(file) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(file); }
      catch { /* Some mobile browsers only decode this format through an image element. */ }
    }
    const url = URL.createObjectURL(file);
    try { return await loadImage(url); }
    finally { URL.revokeObjectURL(url); }
  }

  async function decode(file) {
    if (!file.size || file.size > maxFile) throw new Error('Photo must be under 20 MB and cannot be empty.');
    const type = await photoType(file);
    const original = type === file.type ? file : new File([file], file.name, {type, lastModified:file.lastModified});
    let printSource = original;
    let source;
    try {
      source = await openPhoto(printSource);
    } catch (error) {
      if (type !== 'image/heic') throw error;
      printSource = await heicToJpg(original);
      source = await openPhoto(printSource);
    }
    try {
      const width = source.naturalWidth || source.width;
      const height = source.naturalHeight || source.height;
      if (width * height > 65e6) throw new Error('Photo is larger than 65 megapixels.');
      const scale = Math.min(1, 700 / Math.max(width, height));
      const image = document.createElement('canvas');
      image.width = Math.max(1, Math.round(width * scale));
      image.height = Math.max(1, Math.round(height * scale));
      image.getContext('2d').drawImage(source, 0, 0, image.width, image.height);
      return {file:original, printSource, image, width, height, zoom:1, rotation:0, panX:0, panY:0};
    } finally {
      source.close?.();
    }
  }

  async function loadSamples(url) {
    const sheet = await loadImage(url, !url.startsWith('data:'));
    const sourceWidth = Math.floor(sheet.naturalWidth / 4);
    const sourceHeight = Math.floor(sheet.naturalHeight / 4);
    return Array.from({length:16}, (_, index) => {
      const image = document.createElement('canvas');
      image.width = sourceWidth - 4;
      image.height = sourceHeight - 4;
      image.getContext('2d').drawImage(sheet, (index % 4) * sourceWidth + 2,
        Math.floor(index / 4) * sourceHeight + 2, image.width, image.height,
        0, 0, image.width, image.height);
      return {image, width:image.width, height:image.height};
    });
  }

  function mount(root) {
    if (root.dataset.mounted) return;
    root.dataset.mounted = 'true';
    const $ = (name) => root.querySelector(`[data-${name}]`);
    const variants = JSON.parse($('variants')?.textContent || '[]');
    const demo = Boolean($('demo'));
    const preview = $('preview');
    const state = {design:designs[0], photos:[], assignments:[], pages:Number($('pages').value), text:{}, page:0, slot:0, flip:0, filter:designs[0].occasion};
    let working = false;
    let samplePhotos = [];
    let saved = null;
    let cachedPDF = null;
    let uploadSession = null;
    let cartAttempted = false;
    let cartFinished = false;
    const contents = ['name','date','message'];
    const view = () => $('orientation').value;
    const capacity = () => state.pages * 2 + 2;
    const currentVariant = () => variants.find((item) =>
      item.size === $('size').value && Number(item.pages) === state.pages && item.orientation === view());
    const dimensions = () => view() === 'Landscape' ? sizes[$('size').value].slice().reverse() : sizes[$('size').value];
    const status = (message, inside = false) => { $(inside ? 'preview-status' : 'status').textContent = message; };
    const progress = (value, inside) => {
      const bar = $(inside ? 'preview-progress' : 'progress');
      bar.hidden = value == null;
      if (value != null) bar.value = value;
    };

    function setWorking(value) {
      working = value;
      ['upload','upload-button','replace','replace-button','sample','auto','save','cart','pdf','jpg','edit','close','flip-prev','flip-next','original','jpg-page','size','pages','orientation']
        .forEach((control) => { $(control).disabled = value; });
      if (!value) {
        $('cart').disabled = cartFinished || (!demo && (!currentVariant()?.available || !root.dataset.backend));
        if (preview.open) flip(false);
      }
    }

    async function run(action, inside = false) {
      if (working) return;
      setWorking(true);
      status('', inside);
      try { await action(); } catch (error) {
        status(error.message || 'Something went wrong. Please try again.', inside);
      } finally {
        progress(null, inside);
        setWorking(false);
      }
    }

    function small(canvas, book, index, length = 480) {
      const landscape = book.orientation === 'Landscape';
      draw(canvas, landscape ? length : Math.round(length * 2 / 3),
        landscape ? Math.round(length * 2 / 3) : length, book, index);
    }

    function readState() {
      return {...state, orientation:view(), dimensions:dimensions()};
    }

    function sampleBook(book) {
      if (!samplePhotos.length) return book;
      const group = Number(book.design.id.split('-')[1]) - 1;
      const first = group * 2;
      const alternate = book.design.layout % 3 === 1;
      const photos = [samplePhotos[first], samplePhotos[first+1]];
      const assignments = Array.from({length:book.pages+2}, (_, index) => {
        if (index === 0) return [alternate ? 1 : 0];
        if (index === book.pages+1) return [alternate ? 0 : 1];
        return index % 4 === 3 ? [0,1] : [index % 2];
      });
      return {...book, photos, assignments, isSample:true};
    }

    function renderCards() {
      $('filters').replaceChildren();
      for (const label of new Set(designs.map((design) => design.occasion))) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-pressed', String(label === state.filter));
        button.addEventListener('click', () => {
          if (working) return;
          state.filter = label;
          renderCards();
          Array.from($('filters').children).find((element) => element.textContent === label)?.focus();
        });
        $('filters').append(button);
      }
      $('designs').replaceChildren();
      for (const design of designs.filter((entry) => entry.occasion === state.filter)) {
        const button = document.createElement('button');
        const art = document.createElement('canvas');
        const label = document.createElement('span');
        art.setAttribute('aria-hidden','true');
        label.textContent = design.title;
        button.type = 'button';
        button.className = 'cwsp-card';
        button.setAttribute('aria-pressed', String(design === state.design));
        button.title = design.style;
        button.append(art, label);
        button.addEventListener('click', () => {
          if (working) return;
          state.design = design;
          for (const item of $('designs').children) item.setAttribute('aria-pressed', String(item === button));
          state.page = 0;
          state.slot = 0;
          render();
          if (matchMedia('(max-width: 1050px)').matches) {
            $('size').focus({preventScroll:true});
            $('size').closest('.cwsp-editor').scrollIntoView({block:'start'});
          }
        });
        small(art, sampleBook({...readState(), design, text:{}, photos:[], assignments:[]}), 0, 160);
        $('designs').append(button);
      }
    }

    const getPhoto = () => state.photos[state.assignments[state.page]?.[state.slot]];
    function render() {
      const book = readState();
      const variant = currentVariant();
      const amount = variant ? variant.price / 100 : prices[state.pages][Object.keys(sizes).indexOf($('size').value)];
      $('price').textContent = '₹' + amount.toLocaleString('en-IN');
      $('spec').textContent = `${state.pages} inner pages · ${state.pages / 2} double-sided sheets · 2 separate covers`;
      $('photo-count').textContent = `${state.photos.length} of ${capacity()} photos added`;
      $('page-canvas').setAttribute('aria-label', pageName(state.page,state.pages) + ' preview');
      small($('page-canvas'), state.photos.length ? book : sampleBook(book), state.page);
      $('sample-label').hidden = !samplePhotos.length || Boolean(state.photos.length);
      $('page').replaceChildren(...Array.from({length:state.pages + 2}, (_, index) => new Option(pageName(index,state.pages), index)));
      $('page').value = state.page;
      $('prev').disabled = state.page === 0;
      $('next').disabled = state.page === state.pages + 1;
      const slots = state.assignments[state.page] ?? [];
      $('slot').replaceChildren(...slots.map((_, index) => new Option(`Photo ${index + 1}`, index)));
      $('slot').value = state.slot;
      const photo = getPhoto();
      $('crops').hidden = !photo;
      if (photo) {
        $('zoom').value = photo.zoom;
        $('pan-x').value = photo.panX;
        $('pan-y').value = photo.panY;
      }
    }

    function navigate(index) {
      state.page = index;
      state.slot = 0;
      render();
    }

    async function addPhotos(files) {
      if (!files.length) return;
      const prepared = [];
      const rejected = [];
      let usedBytes = state.photos.reduce((sum, photo) => sum + photo.file.size, 0);
      progress(0, false);
      status(`Preparing ${files.length} selected photos…`);
      await yieldFrame();
      for (const [i, file] of files.entries()) {
        if (state.photos.length + prepared.length >= capacity()) {
          rejected.push(`${files.length - i} exceed this package’s photo limit. Choose more inner pages to add them.`);
          break;
        }
        try {
          if (usedBytes + file.size > maxOriginals) throw new Error('Combined photo size would exceed 180 MB.');
          prepared.push(await decode(file));
          usedBytes += file.size;
        } catch (error) {
          rejected.push(`${file.name}: ${error.message}`);
        }
        progress(Math.round((i + 1) * 100 / files.length), false);
        status(`Preparing photos · ${i + 1} of ${files.length}`);
      }
      if (prepared.length) {
        state.photos = state.photos.concat(prepared);
        state.assignments = arrange(state.photos.length, state.pages);
        navigate(0);
      }
      const report = rejected.length ? ` ${rejected.slice(0,2).join(' · ')}${rejected.length > 2 ? ` · ${rejected.length - 2} more skipped.` : ''}` : '';
      status(`${prepared.length} photos placed in your book.${report}`);
    }

    function flip(animate = true) {
      const start = state.flip === 0 ? 0 : state.flip * 2 - 1;
      const end = Math.min(start + 1, saved.pages + 1);
      const cover = start === 0 || start === saved.pages + 1;
      $('flip-right').hidden = cover;
      small($('flip-left'), saved, start, 680);
      if (!cover) small($('flip-right'), saved, end, 680);
      $('flip-label').textContent = cover ? pageName(start, saved.pages) : `Pages ${start}–${end}`;
      $('flip-prev').disabled = working || state.flip === 0;
      $('flip-next').disabled = working || state.flip === saved.pages / 2 + 1;
      if (animate) {
        $('jpg-page').value = start;
        const spread = $('flip-left').parentElement;
        spread.classList.remove('cwsp-flipping');
        requestAnimationFrame(() => spread.classList.add('cwsp-flipping'));
      }
    }

    async function fullPage(index, quality = .93) {
      const photos = [];
      const open = [];
      const canvas = document.createElement('canvas');
      try {
        for (const slot of saved.assignments[index]) {
          const photo = saved.photos[slot];
          if (!photo.printSource) {
            photos[slot] = photo;
            continue;
          }
          const source = await openPhoto(photo.printSource);
          open.push(source);
          photos[slot] = {...photo, image:source};
        }
        const [w,h] = saved.dimensions;
        draw(canvas, w * 300, h * 300, {...saved, photos}, index);
        return await jpeg300(canvas, quality);
      } finally {
        for (const source of open) source.close?.();
        canvas.width = 1;
      }
    }

    async function printAll(onPage, quality = .93) {
      const jpgs = [];
      for (let i = 0; i < saved.pages + 2; i++) {
        const jpg = await fullPage(i, quality);
        jpgs.push(jpg);
        if (onPage) await onPage(i, jpg);
        else {
          progress((i + 1) / (saved.pages + 2) * 100, true);
          status(`Preparing print pages · ${i + 1} of ${saved.pages + 2}`, true);
        }
        await yieldFrame();
      }
      return pdf(jpgs, ...saved.dimensions);
    }

    function openPreview(useSamples = false) {
      if (working) return;
      if (useSamples && !samplePhotos.length) return status('Sample photos are loading. Please try again.');
      if (!useSamples && state.photos.length < 2) return status('Add at least two photos for the front and back covers.');
      saved = useSamples ? sampleBook({...readState(),text:{}}) : readState();
      cachedPDF = null;
      uploadSession = null;
      cartAttempted = false;
      cartFinished = false;
      state.flip = 0;
      $('original').replaceChildren(new Option('Choose a photo', ''),
        ...saved.photos.flatMap((photo, i) => photo.file ? [new Option(photo.file.name, i)] : []));
      $('original').closest('label').hidden = Boolean(saved.isSample);
      $('jpg-page').replaceChildren(...Array.from({length:saved.pages + 2}, (_, index) => new Option(pageName(index,saved.pages), index)));
      $('jpg-page').value = 0;
      const empty = saved.assignments.slice(1, -1).filter((slots) => slots.length === 0).length;
      const low = saved.photos.filter((photo) => Math.min(photo.width, photo.height) < Math.min(...saved.dimensions) * 220).length;
      $('quality').hidden = !saved.isSample && !empty && !low;
      $('quality').textContent = saved.isSample ? 'Sample album · Add your own photos to make a personalised version.' : [empty && `${empty} inner pages use design artwork only.`,
        low && `${low} photos may print soft at this size.`].filter(Boolean).join(' ');
      status('', true);
      $('cart').hidden = Boolean(saved.isSample);
      $('cart').disabled = !demo && (!currentVariant()?.available || !root.dataset.backend);
      if ($('cart').disabled) status('This package is not available to order yet.', true);
      flip();
      preview.showModal();
    }

    async function service(path, options) {
      const endpoint = root.dataset.backend.replace(/\/$/, '');
      const response = await fetch(endpoint + path, {cache:'no-store', credentials:'omit', ...options});
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'The private upload service could not save the book. Please retry.');
      }
      return response.json();
    }

    async function secureFiles() {
      if (!uploadSession) {
        const originalTypes = saved.photos.map((photo) => photo.file.type);
        uploadSession = await service('/sessions', {method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({size:$('size').value, orientation:saved.orientation, pages:saved.pages, originalTypes})});
      }
      const {id, token} = uploadSession;
      const base = `/sessions/${id}`;
      const auth = {Authorization:`Bearer ${token}`};
      const completed = new Set((await service(base, {headers:auth})).files);
      async function put(name, file) {
        if (completed.has(name)) return;
        await service(`${base}/files/${name}`, {method:'PUT', headers:{...auth, 'Content-Type':file.type}, body:file});
        completed.add(name);
      }

      const total = saved.photos.length + saved.pages + 3;
      let done = 0;
      function tick() {
        progress(++done * 100 / total, true);
        status(`Saving print files privately · ${done} of ${total}`, true);
      }
      for (const [i, photo] of saved.photos.entries()) {
        await put(`original-${pad(i)}.${extension[photo.file.type]}`, photo.file);
        tick();
      }
      if (!completed.has('print.pdf')) {
        let print = await printAll(async (i, jpg) => {
          await put(filePage(i, saved.pages), jpg);
          tick();
        });
        for (const quality of [.83, .68, .50, .35]) {
          if (print.size < 48 * 1024 * 1024) break;
          print = await printAll(null, quality);
        }
        await put('print.pdf', print);
      }
      tick();
      await service(base + '/seal', {method:'POST', headers:{...auth, 'Content-Type':'application/json'},
        body:JSON.stringify({design:saved.design.id, originalNames:saved.photos.map((photo) => photo.file.name)})});
      return id;
    }

    async function addToCart() {
      if (cartFinished) return;
      if (demo) {
        cartFinished = true;
        status(`Demo cart item added · ${$('size').value} · ${saved.pages} pages · ${saved.orientation} · ${$('price').textContent}`, true);
        return;
      }
      const variant = currentVariant();
      if (!variant?.available || !root.dataset.backend) throw new Error('This package is unavailable.');
      const id = await secureFiles();
      const cartRoot = root.dataset.cartRoot.replace(/\/?$/, '/');
      async function alreadyAdded() {
        const response = await fetch(cartRoot + 'cart.js', {cache:'no-store'});
        if (!response.ok) throw new Error('Your cart could not be checked. Please retry.');
        return (await response.json()).items.some((item) => item.properties?._SpiralBook === id);
      }
      if (!cartAttempted || !await alreadyAdded()) {
        cartAttempted = true;
        const response = await fetch(cartRoot + 'cart/add.js', {
          method:'POST', headers:{'Content-Type':'application/json', Accept:'application/json'},
          body:JSON.stringify({items:[{id:variant.id, quantity:1, properties:{_SpiralBook:id, Design:saved.design.title}}]})
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.description || 'Shopify could not add your book. Please retry.');
        }
      }
      cartFinished = true;
      location.assign(cartRoot + 'cart');
    }

    $('upload-button').addEventListener('click', () => $('upload').click());
    $('replace-button').addEventListener('click', () => $('replace').click());
    $('upload').addEventListener('change', (event) => {
      const files = [...event.target.files];
      event.target.value = '';
      run(() => addPhotos(files));
    });
    $('sample').addEventListener('click', () => openPreview(true));
    $('replace').addEventListener('change', (event) => {
      const file = event.target.files[0];
      const index = state.assignments[state.page]?.[state.slot];
      event.target.value = '';
      if (!file || index == null) return;
      run(async () => {
        const rest = state.photos.reduce((sum, item, i) => sum + (i === index ? 0 : item.file.size), 0);
        if (rest + file.size > maxOriginals) throw new Error('The combined photo size must be under 180 MB.');
        state.photos[index] = await decode(file);
        render();
        status('Photo replaced.');
      });
    });
    $('auto').addEventListener('click', () => {
      state.assignments = arrange(state.photos.length, state.pages);
      navigate(0);
      status('Photos arranged in upload order.');
    });
    $('pages').addEventListener('change', () => {
      const proposed = Number($('pages').value);
      if (state.photos.length > proposed * 2 + 2) {
        $('pages').value = state.pages;
        return status('This smaller package cannot fit the current photos.');
      }
      state.pages = proposed;
      state.assignments = arrange(state.photos.length, state.pages);
      navigate(0);
    });
    $('size').addEventListener('change', render);
    $('orientation').addEventListener('change', () => { renderCards(); render(); });
    $('page').addEventListener('change', () => navigate(Number($('page').value)));
    $('prev').addEventListener('click', () => navigate(state.page-1));
    $('next').addEventListener('click', () => navigate(state.page+1));
    $('slot').addEventListener('change', () => {state.slot = Number($('slot').value); render();});
    for (const [control, key] of [['zoom','zoom'],['pan-x','panX'],['pan-y','panY']]) {
      $(control).addEventListener('input', () => {
        const photo = getPhoto();
        if (!photo) return;
        photo[key] = Number($(control).value);
        small($('page-canvas'), readState(), state.page);
      });
    }
    $('rotate').addEventListener('click', () => {
      const photo = getPhoto();
      if (photo) { photo.rotation = (photo.rotation + 90) % 360; render(); }
    });
    $('reset').addEventListener('click', () => {
      const photo = getPhoto();
      if (photo) { Object.assign(photo,{zoom:1,rotation:0,panX:0,panY:0}); render(); }
    });
    contents.forEach((field) => $(field).addEventListener('input', () => {
      state.text[field] = $(field).value.trim();
      small($('page-canvas'), readState(), state.page);
    }));
    $('save').addEventListener('click', () => openPreview());
    $('close').addEventListener('click', () => preview.close());
    $('edit').addEventListener('click', () => preview.close());
    preview.addEventListener('cancel', (event) => { if (working) event.preventDefault(); });
    $('flip-prev').addEventListener('click', () => {state.flip--; flip();});
    $('flip-next').addEventListener('click', () => {state.flip++; flip();});
    $('jpg').addEventListener('click', () => run(async () => {
      const index = Number($('jpg-page').value);
      download(await fullPage(index), filePage(index,saved.pages));
      status(pageName(index,saved.pages) + ' downloaded.', true);
    }, true));
    $('original').addEventListener('change', () => {
      const photo = $('original').value === '' ? null : saved.photos[Number($('original').value)];
      if (photo) download(photo.file, photo.file.name);
      $('original').value = '';
    });
    $('pdf').addEventListener('click', () => run(async () => {
      cachedPDF ??= await printAll();
      download(cachedPDF, 'cartwala-spiral-photo-book.pdf');
      status('Print PDF downloaded.', true);
    }, true));
    $('cart').addEventListener('click', () => run(addToCart, true));
    state.assignments = arrange(0, state.pages);
    function renderSamples() {
      const book = readState();
      small($('hero-cover'), sampleBook({...book, orientation:'Portrait'}), 0, 360);
      small($('hero-back'), sampleBook({...book, orientation:'Portrait', design:designs.find((d)=>d.title === 'The Travel Journal')}), 0, 300);
      renderCards();
      render();
    }
    renderSamples();
    if (root.dataset.sampleSheet) {
      loadSamples(root.dataset.sampleSheet).then((photos) => {
        samplePhotos = photos;
        renderSamples();
      }).catch(() => {});
    }
  }

  document.querySelectorAll('[data-cw-spiral]').forEach(mount);
  document.addEventListener('shopify:section:load', (event) => event.target.querySelectorAll('[data-cw-spiral]').forEach(mount));
})();
