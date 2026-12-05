(() => {
  const {placement} = window.CartwalaSpiralRender;
  const defaults = {zoom:1,panX:0,panY:0,rotation:0,brightness:100,contrast:100,saturation:100};
  const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
  const center = (a,b) => b ? [(a[0]+b[0])/2,(a[1]+b[1])/2] : a;
  const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);

  function transform(photo, initial, w, h, before, after, requestedZoom) {
    const zoom = clamp(requestedZoom,1,6);
    const old = placement(initial,w,h);
    const room = placement({...initial,zoom},w,h);
    const ratio = zoom / (initial.zoom || 1);
    const left = after[0]+(old.x-before[0])*ratio-w/2;
    const top = after[1]+(old.y-before[1])*ratio-h/2;
    Object.assign(photo,{zoom,
      panX:room.roomX ? clamp(left*200/room.roomX,-100,100) : 0,
      panY:room.roomY ? clamp(top*200/room.roomY,-100,100) : 0});
  }

  function mount(root,{entry,apply,decode}) {
    const $ = key => root.querySelector(`[data-${key}]`);
    const bar = $('photo-tools');
    const feedback = $('photo-feedback');
    const fields = [['zoom','zoom'],['brightness','brightness'],['contrast','contrast'],['saturation','saturation']];
    let active, pending = false;

    function update() {
      const found = active && entry(active.index);
      if (!found) return;
      $('photo-selected').textContent = `Photo ${active.index+1} · ${found.label}`;
      for (const [field,key] of fields) {
        const input = $('inline-'+field);
        input.value = found.photo[key] ?? defaults[key];
        input.closest('label').querySelector('output').textContent =
          key === 'zoom' ? `${Number(input.value).toFixed(2)}×` : `${input.value}%`;
      }
    }

    function select(index, host, surface) {
      if (pending || !entry(index)) return false;
      if (active?.surface !== surface) active?.surface?.removeAttribute('data-photo-active');
      active = {index,host,surface};
      surface?.setAttribute('data-photo-active','');
      if (bar.parentElement !== host) host.append(bar);
      bar.hidden = false;
      feedback.textContent = '';
      update();
      return true;
    }

    function clear() {
      active?.surface?.removeAttribute('data-photo-active');
      active = null;
      bar.hidden = true;
    }

    function edit(action) {
      if (!active || pending) return;
      const found = entry(active.index);
      if (!found) return;
      action(found.photo,found.area);
      apply(active.index,found.photo,true);
      update();
    }

    for (const [field,key] of fields) {
      $('inline-'+field).addEventListener('input',event => {
        const value = Number(event.target.value);
        edit((photo,{w,h}) => {
          const middle = [w/2,h/2];
          if (key === 'zoom') transform(photo,{...defaults,...photo},w,h,middle,middle,value);
          else photo[key] = value;
        });
      });
    }
    $('inline-rotate').addEventListener('click',()=>edit(photo=>{
      Object.assign(photo,{rotation:((photo.rotation || 0)+90)%360,panX:0,panY:0});
    }));
    $('inline-reset').addEventListener('click',()=>edit(photo=>Object.assign(photo,defaults)));
    $('inline-hide').addEventListener('click',()=>{
      const target=active?.surface;
      clear();
      target?.focus({preventScroll:true});
    });
    $('inline-change').addEventListener('click',()=>$('inline-file').click());
    $('inline-file').addEventListener('change',async event=>{
      const file=event.target.files[0];
      event.target.value='';
      if (!active || !file || pending) return;
      const selection = active;
      pending = true;
      $('inline-change').disabled = true;
      feedback.textContent = 'Opening photo…';
      try {
        const photo = await decode(file,selection.index);
        if (active === selection) {
          apply(selection.index,photo,true);
          feedback.textContent = '';
          update();
        }
      } catch (error) {
        if (active === selection) feedback.textContent = error.message;
      } finally {
        pending = false;
        $('inline-change').disabled = false;
      }
    });

    function bind(surface,index,host,canEdit) {
      const points = new Map();
      let gesture;
      function point(event) {
        const rect = surface.getBoundingClientRect();
        return [event.clientX-rect.left,event.clientY-rect.top];
      }
      function baseline() {
        const [a,b] = points.values();
        gesture = a ? {initial:{...defaults,...entry(index)?.photo},anchor:center(a,b),
          distance:b ? Math.max(1,distance(a,b)) : null} : null;
      }
      function adjust(initial,before,after,zoom) {
        const found = entry(index);
        if (!found) return;
        transform(found.photo,initial,surface.clientWidth,surface.clientHeight,before,after,zoom);
        apply(index,found.photo,false);
        update();
      }
      surface.addEventListener('click',()=>{if(canEdit()) select(index,host,surface);});
      surface.addEventListener('pointerdown',event=>{
        if (!canEdit() || pending || (event.pointerType==='mouse' && event.button!==0) || points.size>=2) return;
        if (!points.size && !select(index,host,surface)) return;
        event.preventDefault();
        event.stopPropagation();
        surface.focus({preventScroll:true});
        points.set(event.pointerId,point(event));
        surface.setPointerCapture(event.pointerId);
        baseline();
      });
      surface.addEventListener('pointermove',event=>{
        if (!gesture || !points.has(event.pointerId) || !canEdit()) return;
        event.stopPropagation();
        points.set(event.pointerId,point(event));
        const [a,b] = points.values();
        const zoom = b ? gesture.initial.zoom*distance(a,b)/gesture.distance : gesture.initial.zoom;
        adjust(gesture.initial,gesture.anchor,center(a,b),zoom);
      });
      for (const type of ['pointerup','pointercancel','lostpointercapture']) {
        surface.addEventListener(type,event=>{
          if (!points.delete(event.pointerId)) return;
          event.stopPropagation();
          baseline();
        });
      }
      surface.addEventListener('wheel',event=>{
        if (!canEdit() || !select(index,host,surface)) return;
        event.preventDefault();
        const p = point(event);
        const initial = {...defaults,...entry(index).photo};
        const delta = event.deltaY*(event.deltaMode===1 ? 16 : event.deltaMode===2 ? surface.clientHeight : 1);
        adjust(initial,p,p,initial.zoom*Math.exp(-delta*.002));
      },{passive:false});
      surface.addEventListener('keydown',event=>{
        const offsets = {ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
        const d = offsets[event.key];
        const factor = event.key==='-' ? 1/1.12 : ['+','='].includes(event.key) ? 1.12 : 1;
        if ((!d && factor===1) || !canEdit() || !select(index,host,surface)) return;
        event.preventDefault();
        event.stopPropagation();
        const p = [surface.clientWidth/2,surface.clientHeight/2];
        adjust({...defaults,...entry(index).photo},p,d ? [p[0]+d[0],p[1]+d[1]] : p,
          (entry(index).photo.zoom || 1)*factor);
      });
    }
    return {bind,select,clear};
  }

  window.CartwalaSpiralCrop = {mount};
})();
