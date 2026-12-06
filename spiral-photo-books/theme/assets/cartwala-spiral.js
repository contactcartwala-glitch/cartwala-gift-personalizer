(() => {
  const designs = window.CartwalaSpiralDesigns;
  const {draw, arrange, geometry} = window.CartwalaSpiralRender;
  const {jpeg300, pdf, imposedPDF, zipFiles} = window.CartwalaSpiralPrint;
  const prices = {10:[199,299,399],20:[349,499,699],30:[499,699,999],40:[649,899,1299]};
  const sizes = {'4×6':[4,6], '6×9':[6,9], '8×12':[8,12]};
  const maxFile = 20 * 1024 * 1024;
  const maxOriginals = 180 * 1024 * 1024;
  const extension = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic'};
  const pad = (n) => String(n).padStart(3, '0');
  const insideNames = {'front-inside':'Inside front cover','back-inside':'Inside back cover'};
  const readingOrder = pages => [0,'front-inside',...Array.from({length:pages},(_,n)=>n+1),'back-inside',pages+1];
  const pageName = (index, pages) => insideNames[index] || (index === 0 ? 'Front cover' : index === pages + 1 ? 'Back cover' : `Page ${index}`);
  const filePage = (index, pages) => index in insideNames ? `${index}-cover.jpg` : `${pad(index)}-${index === 0 ? 'front-cover' : index === pages + 1 ? 'back-cover' : 'page'}.jpg`;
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

  async function loadSamples(url, columns = 4, rows = 4) {
    const sheet = await loadImage(url, !url.startsWith('data:'));
    const sourceWidth = Math.floor(sheet.naturalWidth / columns);
    const sourceHeight = Math.floor(sheet.naturalHeight / rows);
    return Array.from({length:columns * rows}, (_, index) => {
      const image = document.createElement('canvas');
      image.width = sourceWidth - 4;
      image.height = sourceHeight - 4;
      image.getContext('2d').drawImage(sheet, (index % columns) * sourceWidth + 2,
        Math.floor(index / columns) * sourceHeight + 2, image.width, image.height,
        0, 0, image.width, image.height);
      const focus = [.34,.53,.35,.53,.37,.54,.35,.54,.38,.51,.41,.42,.39,.39,.47,.46];
      return {image, width:image.width, height:image.height, focusY:focus[index]};
    });
  }

  function mount(root) {
    if (root.dataset.mounted) return;
    root.dataset.mounted = 'true';
    const $ = (name) => root.querySelector(`[data-${name}]`);
    const variants = JSON.parse($('variants')?.textContent || '[]');
    const demo = Boolean($('demo'));
    const preview = $('preview');
    const editor = $('album-editor');
    const stageLabels = ['Your Book','Upload Photos','Edit Your Book','Preview'];
    let planned = 12;
    let coverPhotos = [];
    let birthdayPeople = [];
    let pinkParty;
    const priced = (amount) => '₹' + amount.toLocaleString('en-IN');
    const spreadPages = new Map();
    let studioPaint = null;
    let draftTimer;
    let draftWrite = Promise.resolve();
    let draftRecord;
    const database = new Promise((resolve,reject) => {
      const request = indexedDB.open('cartwala-spiral-editor',1);
      request.onupgradeneeded = () => request.result.createObjectStore('drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.catch(() => {});
    async function draftAction(mode, action) {
      const db = await database;
      return new Promise((resolve,reject) => {
        const tx = db.transaction('drafts',mode);
        const request = action(tx.objectStore('drafts'));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    }

    function persistLater() {
      if (!state.photos.length && !draftRecord) return;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => {
        if (!state.photos.length) {
          draftRecord = null;
          draftWrite = draftWrite.then(() => draftAction('readwrite',store => store.delete('current'))).catch(() => {});
          return;
        }
        const {text, titleSize, titleRotation, background, decorations} = readState();
        const draft = {design:state.design.id, size:$('size').value, pages:state.pages, orientation:view(), layout:perPage(), planned,
          text:{...text}, titleSize,titleRotation,background,decorations,
          photos:state.photos.map(({file,zoom,rotation,panX,panY,brightness,contrast,saturation}) =>
            ({file,zoom,rotation,panX,panY,brightness,contrast,saturation}))};
        draftRecord = draft;
        draftWrite = draftWrite.then(() => draftAction('readwrite',store=>store.put(draft,'current'))).catch(() => {});
      },280);
    }

    draftAction('readonly',store => store.get('current')).then(record => {
      if (!draftRecord && record?.photos?.length) {
        draftRecord=record;
        if (!state.photos.length && stage === 1) $('resume').hidden = false;
      }
    }).catch(() => {});
    let stage = 1;
    if (root.dataset.coil) root.style.setProperty('--cwsp-coil', `url("${root.dataset.coil}")`);
    if (root.dataset.scene) root.style.setProperty('--cwsp-scene', `url("${root.dataset.scene}")`);
    const state = {design:designs[0], photos:[], assignments:[], pages:Number($('pages').value), text:{}, flip:0, filter:designs[0].occasion};
    let working = false;
    let samplePhotos = [];
    let babyPhotos = [];
    let saved = null;
    let cachedPDF = null;
    let uploadSession = null;
    let cartAttempted = false;
    let cartFinished = false;
    const contents = ['name','date','message'];
    const view = () => $('orientation').value;
    const perPage = () => Number($('photos-per-page').value);
    const photoLimit = (pages) => pages * perPage() + 2;
    const capacity = () => photoLimit(state.pages);
    const arrangePhotos = () => arrange(state.photos.length, state.pages, perPage());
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
      ['upload','upload-button','preview-confirm','sample','auto','save','cart','pdf','sheet-pdf','print-zip','originals-zip','jpg','edit','close','flip-prev','flip-next','original','jpg-page','size','pages','orientation','photos-per-page','create-album','next-upload','add-photos','editor-close','stage-back']
        .forEach((control) => { $(control).disabled = value; });
      updateStepButtons();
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
      const long = Math.round(length / 3) * 3;
      const short = long * 2 / 3;
      draw(canvas, landscape ? long : short, landscape ? short : long, book, index);
    }

    function readState() {
      return {...state, orientation:view(), dimensions:dimensions(), titleSize:Number($('title-size').value),
        titleRotation:Number($('title-rotation').value), background:$('background').checked, decorations:$('decorations').checked};
    }

    function sampleBook(book) {
      if (!samplePhotos.length) return book;
      const group = Number(book.design.id.split('-')[1]) - 1;
      const groupPhotos = group === 0 && coverPhotos[0]
        ? coverPhotos[0].map((photo,i) => (i === 1 && pinkParty) || birthdayPeople[[2,-1,1,3,4,5][i]] || photo)
        : coverPhotos[group];
      const pool = group === 3 && babyPhotos.length ? babyPhotos : groupPhotos?.length ? groupPhotos : samplePhotos.slice(group * 2, group * 2 + 2);
      const photos = pool.length > 8
        ? [0,1,3,4,6,8].map(offset => pool[(book.design.layout + offset) % pool.length])
        : pool;
      const unique = groupPhotos?.[book.design.layout];
      const first = unique ? photos.length : book.design.layout % 3 === 1 ? 1 : 0;
      const assignments = Array.from({length:book.pages+2}, (_, index) => {
        if (index === 0) return [first];
        if (index === book.pages+1) return [(book.design.layout + 3) % photos.length];
        const slots = photos.length > 2 ? (index % 3 === 1 ? 6 : index % 3 === 2 ? 4 : 2) : 2;
        return Array.from({length:slots}, (_, slot) => (book.design.layout + index * 3 + slot) % photos.length);
      });
      return {...book, photos:unique ? [...photos,unique] : photos, assignments, isSample:true};
    }

    function updateStepButtons() {
      root.querySelectorAll('[data-step]').forEach((button) => {
        const step = Number(button.dataset.step);
        if (step === stage) button.setAttribute('aria-current','step');
        else button.removeAttribute('aria-current');
        button.disabled = working || (step >= 3 && state.photos.length < 2);
      });
      $('stage-back').disabled = working || stage === 1;
      $('create-album').disabled = working || state.photos.length < 2;
    }

    function changeStage(next) {
      if (stage !== next) crop.clear();
      stage = next;
      $('resume').hidden = next !== 1 || Boolean(state.photos.length) || !draftRecord;
      root.querySelectorAll('[data-stage]').forEach((item) => { item.hidden = Number(item.dataset.stage) !== next; });
      $('stage-title').textContent = stageLabels[next - 1];
      updateStepButtons();
      if (next === 3) ensureStudioSpreads();
      editor.scrollTop = 0;
    }

    function showProduct(show) {
      $('gallery-view').hidden = show;
      $('product-view').hidden = !show;
      if (show) {
        render();
        $('product-back').focus({preventScroll:true});
        root.scrollIntoView({block:'start'});
      } else {
        renderCards();
        $('designs').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
        $('designs').closest('section').scrollIntoView({block:'start'});
      }
    }

    function photoTile(photo,index) {
      const thumbnail = document.createElement('canvas');
      thumbnail.width = 120;
      thumbnail.height = 120;
      thumbnail.setAttribute('role','img');
      thumbnail.setAttribute('aria-label',photo.file.name);
      if (index !== undefined && ((photo.zoom || 1) > 1 || photo.rotation || photo.brightness !== 100 || photo.contrast !== 100 || photo.saturation !== 100)) {
        const found = cropEntry(index);
        if (found) {
          const scale = 120/Math.max(found.area.w,found.area.h);
          window.CartwalaSpiralRender.drawCrop(thumbnail,photo,Math.round(found.area.w*scale),Math.round(found.area.h*scale));
          return thumbnail;
        }
      }
      const scale = Math.min(120 / photo.image.width, 120 / photo.image.height);
      const w = photo.image.width * scale, h = photo.image.height * scale;
      thumbnail.getContext('2d').drawImage(photo.image,(120-w)/2,(120-h)/2,w,h);
      return thumbnail;
    }

    function tileButton(label, symbol, action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label',label);
      button.textContent = symbol;
      button.addEventListener('click', () => {if (!working) action();});
      return button;
    }

    function updateOrder() {
      crop.clear();
      state.assignments = arrangePhotos();
      render();
      renderUploadThumbnails();
      renderArrange();
      persistLater();
    }

    function cropEntry(index) {
      const photo = state.photos[index];
      if (!photo) return null;
      const page = state.assignments.findIndex(slots=>slots.includes(index));
      if (page<0) return null;
      const book=readState();
      const [w,h]=book.dimensions.map(inches=>inches*300);
      const area=geometry(w,h,book,page).areas.find(box=>box.row===index);
      return {photo,area,label:pageName(page,state.pages)};
    }

    const crop = window.CartwalaSpiralCrop.mount(root,{
      entry:cropEntry,
      async decode(file,index) {
        const bytes=state.photos.reduce((sum,item,i)=>sum+(i===index ? 0 : item.file.size),file.size);
        if(bytes>maxOriginals) throw new Error('The combined photo size must be under 180 MB.');
        return decode(file);
      },
      apply(index,photo,refreshTile) {
        state.photos[index]=photo;
        persistLater();
        if (refreshTile && stage===2) {
          $('uploads').children[index]?.querySelector('canvas')?.replaceWith(photoTile(photo,index));
        }
        if (refreshTile) renderArrange();
        paintStudio();
        if (preview.open && saved && !saved.isSample) {
          saved=readState();
          const original=$('original').options[index+1];
          if (original) original.textContent=photo.file.name;
          cachedPDF=null;
          uploadSession=null;
          cartAttempted=false;
          cartFinished=false;
          flip(false);
        }
      }
    });

    function renderUploadThumbnails() {
      $('uploads').replaceChildren(...state.photos.map((photo, i) => {
        const tile = document.createElement('div');
        tile.className = 'cwsp-photo-tile';
        const number = document.createElement('span');
        number.textContent = i+1;
        const selected = document.createElement('i');
        selected.textContent = '✓';
        selected.setAttribute('aria-hidden','true');
        const remove = tileButton(`Remove photo ${i+1}`, '×', () => {
          state.photos.splice(i,1);
          updateOrder();
        });
        const editPhoto=tileButton(`Adjust photo ${i+1}`,'⌑',()=>crop.select(i,$('upload-photo-tools'),editPhoto));
        tile.append(photoTile(photo,i),selected,remove,editPhoto,number);
        return tile;
      }));
    }

    function renderArrange() {
      if (root.querySelector('[data-tool-panel="arrange"]').hidden) return;
      $('arrange-list').replaceChildren(...state.photos.map((photo,index) => {
        const item = document.createElement('div');
        const label = document.createElement('span');
        label.textContent = String(index+1);
        const move = (delta) => {
          const next = index + delta;
          if (next < 0 || next >= state.photos.length) return;
          [state.photos[index],state.photos[next]] = [state.photos[next],state.photos[index]];
          updateOrder();
          $('arrange-list').children[next].querySelector(delta === -1 ? 'button' : 'button:last-child').focus();
        };
        const earlier = tileButton(`Move photo ${index+1} earlier`, '↑', () => move(-1));
        const later = tileButton(`Move photo ${index+1} later`, '↓', () => move(1));
        earlier.disabled = index === 0;
        later.disabled = index === state.photos.length-1;
        item.append(photoTile(photo),label,earlier,later);
        return item;
      }));
    }

    function openTool(name) {
      root.querySelectorAll('[data-tool-panel]').forEach((panel) => {panel.hidden = panel.dataset.toolPanel !== name;});
      root.querySelectorAll('[data-tool]').forEach((button) => button.setAttribute('aria-pressed',String(button.dataset.tool===name)));
      if (name === 'arrange') renderArrange();
    }

    function mountPhotoHits(canvas,hits,book,index,host) {
      const areas = book.isSample || index in insideNames || index===null ? [] :
        geometry(canvas.width,canvas.height,book,index).areas.filter(area=>area.row!==undefined);
      const key = JSON.stringify(areas);
      if (hits.dataset.areas===key) return;
      hits.dataset.areas=key;
      hits.replaceChildren(...areas.map(({row,x,y,w,h})=>{
        const button=document.createElement('button');
        button.type='button';
        button.setAttribute('aria-label',`Adjust photo ${row+1} on ${pageName(index,book.pages).toLowerCase()}`);
        button.style.left=`${100*x/canvas.width}%`;
        button.style.top=`${100*y/canvas.height}%`;
        button.style.width=`${100*w/canvas.width}%`;
        button.style.height=`${100*h/canvas.height}%`;
        crop.bind(button,row,host,()=>!working);
        return button;
      }));
    }

    function paintStudio() {
      if (stage !== 3 || !editor.open) return;
      cancelAnimationFrame(studioPaint);
      studioPaint = requestAnimationFrame(() => {
        const book = readState();
        const bounds = editor.getBoundingClientRect();
        const length = editor.clientWidth < 700 ? 420 : 720;
        for (const [index,{canvas,hits}] of spreadPages) {
          const rect=canvas.getBoundingClientRect();
          if(rect.bottom <= bounds.top-120 || rect.top >= bounds.bottom+150) continue;
          small(canvas,book,index,length);
          mountPhotoHits(canvas,hits,book,index,$('studio-photo-tools'));
        }
      });
    }

    function ensureStudioSpreads() {
      const length = state.pages + 4;
      if (spreadPages.size !== length) {
        crop.clear();
        spreadPages.clear();
        const container = $('edit-spreads');
        container.replaceChildren();
        const spreads = [[state.pages+1,0],['front-inside',1]];
        for (let i=2; i<=state.pages; i+=2) spreads.push([i,i < state.pages ? i+1 : 'back-inside']);
        for (const [left,right] of spreads) {
          const row = document.createElement('div');
          row.className = 'cwsp-studio-spread';
          for (const index of [left,right]) {
            const side = document.createElement('div');
            side.className = 'cwsp-studio-side';
            const canvas = document.createElement('canvas');
            const art=document.createElement('div');
            art.className='cwsp-studio-art';
            const hits=document.createElement('div');
            hits.className='cwsp-photo-hits';
            const caption=document.createElement('span');
            caption.textContent=pageName(index,state.pages);
            art.append(canvas,hits);
            side.append(art,caption);
            spreadPages.set(index,{canvas,hits});
            row.append(side);
          }
          container.append(row);
        }
      }
      $('edit-spreads').dataset.orientation = view();
      paintStudio();
    }

    function setBookScene(picture,design) {
      const group = Number(design.id.split('-')[1])-1;
      const scenes = [[0,1,3],[0,1,2],[1,2,3],[1,0,3],[2,1,0],[3,1,2],[2,0,3],[3,2,1]][group];
      picture.dataset.bookScene = scenes[design.layout%scenes.length];
      picture.dataset.bookPose = design.layout%3;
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
      const matching = designs.filter((entry) => entry.occasion === state.filter);
      $('design-count').textContent = `${matching.length} / ${matching.length}`;
      $('designs').replaceChildren();
      for (const design of matching) {
        const button = document.createElement('button');
        const art = document.createElement('canvas');
        const label = document.createElement('strong');
        const action = document.createElement('span');
        action.className='cwsp-card-action';
        action.textContent='Select Design ›';
        action.setAttribute('aria-hidden','true');
        button.setAttribute('aria-label',design.title);
        art.setAttribute('aria-hidden','true');
        label.textContent = design.title;
        label.className = 'cwsp-sr';
        button.type = 'button';
        button.className = 'cwsp-card';
        button.setAttribute('aria-pressed', String(design === state.design));
        button.title = design.style;
        const picture = document.createElement('div');
        picture.className = 'cwsp-card-picture';
        setBookScene(picture,design);
        const binding = document.createElement('div');
        binding.className = 'cwsp-bound';
        binding.append(art);
        picture.append(binding);
        button.append(picture, label, action);
        button.addEventListener('click', () => {
          if (working) return;
          state.design = design;
          for (const item of $('designs').children) item.setAttribute('aria-pressed', String(item === button));
          showProduct(true);
        });
        small(art, sampleBook({...readState(), orientation:'Landscape', design, text:{}, photos:[], assignments:[]}), 0, 450);
        $('designs').append(button);
      }
    }

    function render() {
      const book = readState();
      const variant = currentVariant();
      const amount = variant ? variant.price / 100 : prices[state.pages][Object.keys(sizes).indexOf($('size').value)];
      $('design-title').textContent = state.design.title;
      $('price').textContent = priced(amount);
      $('plan-price').textContent = priced(amount);
      $('package-price').textContent = priced(amount);
      $('package-label').textContent = `Album · ${state.pages} inner pages`;
      $('upload-price').textContent = priced(amount);
      $('upload-summary').textContent = `${state.pages} Pages`;
      $('upload-note').textContent = `${state.photos.length} photos · 2 separate covers`;
      $('upload-hint').hidden = Boolean(state.photos.length);
      $('upload-button').textContent = state.photos.length ? '＋ Add More Photos' : 'Choose photos';
      for (const key of ['size','pages','orientation']) {
        if (key !== 'orientation') $('plan-'+key).value = $(key).value;
        $('edit-'+key).value = $(key).value;
      }
      root.querySelectorAll('[data-plan-view]').forEach(button =>
        button.setAttribute('aria-pressed',String(button.dataset.planView===book.orientation)));
      const productScene = $('product-cover').closest('.cwsp-product-scene');
      productScene.dataset.bookOrientation = book.orientation;
      setBookScene(productScene,book.design);
      $('edit-layout').value = String(perPage());
      planned = Math.max(2,Math.min(capacity(),planned));
      $('plan-range').max = photoLimit(40);
      $('plan-number').max = photoLimit(40);
      $('plan-range').value = planned;
      $('plan-number').value = planned;
      root.querySelectorAll('[data-layout-count]').forEach(button => button.setAttribute('aria-pressed',String(Number(button.dataset.layoutCount)===perPage())));
      $('spec').textContent = `${state.pages} inner pages · ${state.pages / 2} double-sided sheets · 2 separate covers`;
      const [width, height] = book.dimensions;
      productScene.style.setProperty('--book-width',String(width));
      productScene.style.setProperty('--book-height',String(height));
      $('mock-width').textContent = width + ' in wide';
      $('mock-height').textContent = height + ' in tall';
      $('product-cover').setAttribute('aria-label','Spiral photo book, ' + width + ' inches wide and ' + height + ' inches tall');
      const sizeLabel = width + ' in wide × ' + height + ' in tall';
      const cm = value => (value*2.54).toFixed(1);
      $('trim').textContent = 'Finished page: ' + sizeLabel + ' (' + cm(width) + ' × ' + cm(height) + ' cm)';
      $('plan-trim').textContent = sizeLabel;
      $('edit-trim').textContent = sizeLabel;
      for (const example of root.querySelectorAll('[data-size-example]')) {
        const [short,long] = sizes[example.dataset.sizeExample];
        const [w,h] = book.orientation === 'Landscape' ? [long,short] : [short,long];
        example.style.setProperty('--size-width',String(w));
        example.style.setProperty('--size-height',String(h));
        example.toggleAttribute('data-selected',example.dataset.sizeExample === $('size').value);
        example.querySelector('[data-example-dimensions]').textContent = w + ' × ' + h + ' in';
      }
      $('plan').textContent = `${state.pages} inner pages + covers · ${planned} planned photos`;
      small($('product-cover'), sampleBook({...book, photos:[], assignments:[], text:{}}), 0, 660);
      $('photo-count').textContent = `${state.photos.length} of ${capacity()} photos added`;
      updateStepButtons();
      if (stage === 3) ensureStudioSpreads();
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
        state.assignments = arrangePhotos();
        render();
        renderUploadThumbnails();
        persistLater();
      }
      const report = rejected.length ? ` ${rejected.slice(0,2).join(' · ')}${rejected.length > 2 ? ` · ${rejected.length - 2} more skipped.` : ''}` : '';
      status(`${prepared.length} photos placed in your book.${report}`);
    }

    function flip(animate = true) {
      const last = saved.pages / 2 + 2;
      const cover = state.flip === 0 || state.flip === last;
      const start = state.flip === 0 ? 0 : state.flip === last ? saved.pages+1 : state.flip === 1 ? 'front-inside' : (state.flip-1)*2;
      const end = cover ? null : start === saved.pages ? 'back-inside' : start === 'front-inside' ? 1 : start+1;
      $('flip-other').hidden = cover;
      const spread = $('spread');
      spread.toggleAttribute('data-open-spread', !cover);
      $('flip-left').parentElement.dataset.bindingSide = state.flip === last ? 'right' : 'left';
      small($('flip-left'), saved, start, 681);
      if (!cover) small($('flip-right'), saved, end, 681);
      $('flip-label').textContent = start === 'front-inside' ? 'Inside front cover · Page 1'
        : end === 'back-inside' ? `Page ${start} · Inside back cover`
        : end !== null ? `Pages ${start}–${end}` : pageName(start,saved.pages);
      $('flip-prev').disabled = working || state.flip === 0;
      $('flip-next').disabled = working || state.flip === last;
      $('flip-left').dataset.pageIndex = start ?? '';
      $('flip-right').dataset.pageIndex = end ?? '';
      for (const [label,index] of [['flip-left',start],['flip-right',end]]) {
        const canvas = $(label);
        mountPhotoHits(canvas,canvas.nextElementSibling,saved,index,$('preview-photo-tools'));
      }
      if (animate) {
        crop.clear();
        $('jpg-page').value = start ?? end;
        spread.classList.remove('cwsp-flipping');
        requestAnimationFrame(() => spread.classList.add('cwsp-flipping'));
      }
    }

    async function fullPage(index, quality = .93) {
      const photos = [];
      const open = [];
      const canvas = document.createElement('canvas');
      try {
        for (const slot of saved.assignments[index] || []) {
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

    async function printAll(onPage, quality = .93, imposed = false) {
      const order = readingOrder(saved.pages);
      const artwork = new Map();
      for (const [position,index] of order.entries()) {
        const jpg = await fullPage(index, quality);
        artwork.set(index,jpg);
        if (onPage && typeof index === 'number') await onPage(index,jpg);
        if (!onPage) {
          progress((position + 1) / order.length * 100, true);
          status(`Preparing print pages · ${position + 1} of ${order.length}`, true);
        }
        await yieldFrame();
      }
      return imposed ? imposedPDF(artwork,saved.pages,...saved.dimensions) :
        pdf([...artwork.values()], ...saved.dimensions);
    }

    function openPreview(useSamples = false) {
      if (working) return;
      if (useSamples && !samplePhotos.length) {
        $('product-status').textContent = 'Sample photos are loading. Please try again.';
        return;
      }
      if (!useSamples && state.photos.length < 2) return status('Add at least two photos for the front and back covers.');
      crop.clear();
      $('preview-help').textContent = useSamples ? 'Swipe or use the arrows to turn pages.' : 'Drag a photo to move it. Pinch or scroll to zoom.';
      saved = useSamples ? sampleBook({...readState(),text:{}}) : readState();
      if (editor.open) {
        stage = 4;
        updateStepButtons();
      }
      cachedPDF = null;
      uploadSession = null;
      cartAttempted = false;
      cartFinished = false;
      state.flip = 0;
      $('original').replaceChildren(new Option('Choose a photo', ''),
        ...saved.photos.flatMap((photo, i) => photo.file ? [new Option(photo.file.name, i)] : []));
      $('original').closest('label').hidden = Boolean(saved.isSample);
      $('downloads').hidden = Boolean(saved.isSample);
      $('downloads').open = false;
      $('jpg-page').replaceChildren(...readingOrder(saved.pages).map(index => new Option(pageName(index,saved.pages), index)));
      $('jpg-page').value = 0;
      const empty = saved.assignments.slice(1, -1).filter((slots) => slots.length === 0).length;
      const low = saved.photos.filter((photo) => Math.min(photo.width, photo.height) < Math.min(...saved.dimensions) * 220).length;
      $('quality').hidden = !saved.isSample && !empty && !low;
      $('quality').textContent = saved.isSample ? 'Sample album · Add your own photos to make a personalised version.' : [empty && `${empty} inner pages use design artwork only.`,
        low && `${low} photos may print soft at this size.`].filter(Boolean).join(' ');
      status('', true);
      $('cart').hidden = Boolean(saved.isSample);
      $('preview-confirm').hidden = Boolean(saved.isSample);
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
        },.93,true);
        for (const quality of [.83, .68, .50, .35]) {
          if (print.size < 48 * 1024 * 1024) break;
          print = await printAll(null, quality,true);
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

    $('product-back').addEventListener('click', () => showProduct(false));
    editor.addEventListener('scroll', paintStudio, {passive:true});
    root.querySelectorAll('[data-tool]').forEach(button => button.addEventListener('click',() => openTool(button.dataset.tool)));
    for (const key of ['size','pages','orientation']) {
      for (const source of ['plan-', 'edit-']) {
        $(source+key)?.addEventListener('change', event => {
          $(key).value = event.target.value;
          $(key).dispatchEvent(new Event('change'));
          render();
          persistLater();
        });
      }
    }
    function setPlanCount(number) {
      planned = Math.max(2,Math.min(photoLimit(40),Math.round(Number(number) || 2)));
      if (planned > capacity()) {
        const next = [10,20,30,40].find(pages => photoLimit(pages) >= planned);
        $('pages').value = next;
        $('pages').dispatchEvent(new Event('change'));
      } else render();
      persistLater();
    }
    $('plan-number').addEventListener('change',event=>setPlanCount(event.target.value));
    $('plan-range').addEventListener('input',event=>setPlanCount(event.target.value));
    $('plan-minus').addEventListener('click',()=>setPlanCount(planned-1));
    $('plan-plus').addEventListener('click',()=>setPlanCount(planned+1));
    function setLayout(value) {
      $('photos-per-page').value = value;
      $('photos-per-page').dispatchEvent(new Event('change'));
      render();
      persistLater();
    }
    $('edit-layout').addEventListener('change',event=>setLayout(event.target.value));
    root.querySelectorAll('[data-layout-count]').forEach(button=>button.addEventListener('click',()=>setLayout(button.dataset.layoutCount)));
    function updateDesignPicker() {
      $('edit-design').replaceChildren(...designs.filter(design=>design.occasion===$('edit-theme').value)
        .map(design=>new Option(design.title,design.id)));
      if (state.design.occasion === $('edit-theme').value) $('edit-design').value = state.design.id;
    }
    $('edit-theme').replaceChildren(...Array.from(new Set(designs.map(design=>design.occasion)), name=>new Option(name,name)));
    $('edit-theme').addEventListener('change',updateDesignPicker);
    $('edit-design').addEventListener('change',() => {
      state.design = designs.find(design=>design.id === $('edit-design').value) || state.design;
      state.filter = state.design.occasion;
      render();
      persistLater();
    });
    $('start-design').addEventListener('click', () => {
      $('edit-theme').value = state.design.occasion;
      updateDesignPicker();
      openTool('options');
      status('');
      changeStage(1);
      editor.showModal();
    });
    $('resume-yes').addEventListener('click',() => run(async () => {
      if (!draftRecord?.photos?.length) return;
      const draft = draftRecord;
      status('Restoring your photos…');
      const photos = [];
      for (const item of draft.photos) {
        const photo = await decode(item.file);
        Object.assign(photo,{zoom:item.zoom,rotation:item.rotation,panX:item.panX,panY:item.panY,
          brightness:item.brightness ?? 100,contrast:item.contrast ?? 100,saturation:item.saturation ?? 100});
        photos.push(photo);
      }
      state.design = designs.find(design=>design.id===draft.design) || state.design;
      state.filter = state.design.occasion;
      $('size').value=draft.size;
      $('orientation').value=draft.orientation;
      $('pages').value=draft.pages;
      state.pages=draft.pages;
      $('photos-per-page').value=draft.layout;
      $('photos-per-page').dataset.previous=draft.layout;
      planned=draft.planned;
      state.text=draft.text || {};
      contents.forEach(field=>{$(field).value=state.text[field]||'';});
      $('background').checked=draft.background;
      $('decorations').checked=draft.decorations;
      $('title-size').value=draft.titleSize;
      $('title-rotation').value=draft.titleRotation;
      $('edit-theme').value=state.design.occasion;
      updateDesignPicker();
      state.photos=photos;
      updateOrder();
      changeStage(photos.length>=2 ? 3 : 2);
      status('');
    }));
    $('resume-no').addEventListener('click',() => {
      draftRecord=null;
      $('resume').hidden=true;
      clearTimeout(draftTimer);
      draftWrite=draftWrite.then(()=>draftAction('readwrite',store=>store.delete('current'))).catch(()=>{});
    });
    $('editor-close').addEventListener('click', () => editor.close());
    editor.addEventListener('close',crop.clear);
    editor.addEventListener('cancel', (event) => { if (working) event.preventDefault(); });
    $('stage-back').addEventListener('click', () => changeStage(stage - 1));
    root.querySelectorAll('[data-plan-view]').forEach(button => button.addEventListener('click', () => {
      if (working) return;
      $('orientation').value = button.dataset.planView;
      $('orientation').dispatchEvent(new Event('change'));
    }));
    $('next-upload').addEventListener('click', () => changeStage(2));
    $('add-photos').addEventListener('click', () => changeStage(2));
    $('create-album').addEventListener('click', () => {
      status('');
      render();
      changeStage(3);
    });
    root.querySelectorAll('[data-step]').forEach((button) => {
      button.addEventListener('click', () => {
        const next = Number(button.dataset.step);
        if (next === 4) openPreview();
        else changeStage(next);
      });
    });
    $('photos-per-page').addEventListener('change', (event) => {
      if (state.photos.length > capacity()) {
        event.target.value = event.target.dataset.previous;
        return status('The current photos do not fit this layout.');
      }
      event.target.dataset.previous = event.target.value;
      state.assignments = arrangePhotos();
      render();
    });
    const drop = $('upload-button').closest('.cwsp-upload-area');
    drop.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (!working) drop.setAttribute('data-dragover','');
    });
    drop.addEventListener('dragleave', () => drop.removeAttribute('data-dragover'));
    drop.addEventListener('drop', (event) => {
      event.preventDefault();
      drop.removeAttribute('data-dragover');
      run(() => addPhotos([...event.dataTransfer.files]));
    });
    $('upload-button').addEventListener('click', () => $('upload').click());
    $('upload').addEventListener('change', (event) => {
      const files = [...event.target.files];
      event.target.value = '';
      run(() => addPhotos(files));
    });
    $('sample').addEventListener('click', () => openPreview(true));
    $('auto').addEventListener('click', () => {
      state.assignments = arrangePhotos();
      render();
      status('Photos arranged in upload order.');
    });
    $('pages').addEventListener('change', () => {
      const proposed = Number($('pages').value);
      if (state.photos.length > photoLimit(proposed)) {
        $('pages').value = state.pages;
        return status('This smaller package cannot fit the current photos.');
      }
      state.pages = proposed;
      state.assignments = arrangePhotos();
      render();
    });
    $('size').addEventListener('change', render);
    $('orientation').addEventListener('change', () => { renderCards(); render(); });
    contents.forEach((field) => $(field).addEventListener('input', () => {
      state.text[field] = $(field).value.trim();
      paintStudio();
      persistLater();
    }));
    for (const input of ['title-size','title-rotation','background','decorations']) {
      $(input).addEventListener('input',() => {paintStudio(); persistLater();});
    }
    $('editor-cart').addEventListener('click',() => {
      openPreview();
      if (preview.open) $('cart').focus();
    });
    root.querySelectorAll('[data-preview-mode]').forEach(button => button.addEventListener('click',() => {
      preview.dataset.mode = button.dataset.previewMode;
      root.querySelectorAll('[data-preview-mode]').forEach(item => item.setAttribute('aria-pressed',String(item===button)));
    }));
    $('save').addEventListener('click', () => openPreview());
    $('close').addEventListener('click', () => preview.close());
    preview.addEventListener('close', () => {
      crop.clear();
      if (editor.open) changeStage(3);
    });
    $('edit').addEventListener('click', () => preview.close());
    $('preview-confirm').addEventListener('click', () => {
      if (working || !saved || saved.isSample) return;
      persistLater();
      preview.close();
      status('Album ready. You can preview it or add it to cart.');
    });
    preview.addEventListener('cancel', (event) => { if (working) event.preventDefault(); });
    $('flip-prev').addEventListener('click', () => {state.flip--; flip();});
    $('flip-next').addEventListener('click', () => {state.flip++; flip();});
    function turnPage(direction) {
      const button = $(direction > 0 ? 'flip-next' : 'flip-prev');
      if (!button.disabled) button.click();
    }
    preview.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight'].includes(event.key) || event.target.closest('select,input,textarea,summary')) return;
      event.preventDefault();
      turnPage(event.key === 'ArrowRight' ? 1 : -1);
    });
    const pageArea = $('spread');
    let touchStart;
    pageArea.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch' && event.isPrimary) touchStart = [event.clientX,event.clientY];
    });
    pageArea.addEventListener('pointercancel', () => { touchStart = null; });
    pageArea.addEventListener('pointerup', event => {
      if (!touchStart || !event.isPrimary) return;
      const [x,y] = touchStart;
      touchStart = null;
      const distance = event.clientX - x;
      if (Math.abs(distance) > 45 && Math.abs(distance) > Math.abs(event.clientY-y)) turnPage(distance < 0 ? 1 : -1);
    });
    $('jpg').addEventListener('click', () => run(async () => {
      const value = $('jpg-page').value;
      const index = value in insideNames ? value : Number(value);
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
    $('sheet-pdf').addEventListener('click', () => run(async () => {
      download(await printAll(null,.93,true), 'cartwala-spiral-13x19-duplex.pdf');
      status('13 × 19 duplex print PDF downloaded.', true);
    }, true));
    $('print-zip').addEventListener('click', () => run(async () => {
      const imposed = await printAll(null,.93,true);
      const instructions = new Blob(['13 × 19 inches. Actual Size (100%). Duplex, flip on long edge.\n',
        'Print COVER STOCK and INNER STOCK as separate jobs. Test front/back registration.\n',
        'Cut on the marks. Keep sheet 1 on top. Gather cut stacks left to right, then top to bottom.\n',
        'Gather P slots in number order. C1 is the front cover and C2 is the back cover.\n',
        'Bind with one clear, colourless protective sheet outside each printed cover. Do not print on them.\n']);
      download(await zipFiles([{name:'13x19-duplex.pdf',blob:imposed},{name:'READ-ME.txt',blob:instructions}]),
        'cartwala-spiral-print.zip');
      status('Print ZIP downloaded.', true);
    }, true));
    $('originals-zip').addEventListener('click', () => run(async () => {
      const photos = saved.photos.map(({file},i)=>({
        name:`${pad(i+1)}-${file.name.replace(/[\/\\<>:"|?*]/g,'_')}`,blob:file
      }));
      download(await zipFiles(photos,done=>progress(done/photos.length*100,true)),'cartwala-spiral-original-photos.zip');
      status('Original photos ZIP downloaded.', true);
    }, true));
    $('cart').addEventListener('click', () => run(addToCart, true));
    $('photos-per-page').dataset.previous = $('photos-per-page').value;
    state.assignments = arrangePhotos();
    function renderSamples() {
      renderCards();
      render();
    }
    renderSamples();
    if (root.dataset.coverSheets) {
      const urls = root.dataset.coverSheets.split('|').filter(Boolean);
      Promise.all(urls.map(url => loadSamples(url,5,4).catch(() => []))).then(sheets => {
        coverPhotos = sheets.flatMap(photos=>[photos.slice(0,10),photos.slice(10,20)]);
        renderSamples();
      });
    }
    if (root.dataset.birthdayPeople) {
      loadSamples(root.dataset.birthdayPeople,2,3).then(photos => {
        birthdayPeople = photos;
        renderSamples();
      }).catch(() => {});
    }
    if (root.dataset.pinkParty) {
      loadImage(root.dataset.pinkParty,!root.dataset.pinkParty.startsWith('data:')).then(image => {
        pinkParty = {image,width:image.naturalWidth,height:image.naturalHeight};
        renderSamples();
      }).catch(() => {});
    }
    if (root.dataset.babySamples) {
      loadSamples(root.dataset.babySamples).then((photos) => {
        babyPhotos = photos;
        renderSamples();
      }).catch(() => {});
    }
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
